'use strict';
// Real isolated development server; only synthetic local state is seeded.
// No X, Telegram or AI request is permitted by process policy or browser routing.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const root = path.resolve(__dirname, '../../../..');
const { selectSettingsTab, revealSettingsControl } = require(path.join(root, 'scripts/simulation/browser.cjs'));
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'tw-automation-browser-state-'));
const artifacts = fs.mkdtempSync(path.join(os.tmpdir(), 'tw-automation-browser-artifacts-'));
let child, browser;
const password = 'Synthetic-' + crypto.randomBytes(20).toString('hex');

async function start() {
  return new Promise((resolve, reject) => {
    let token, port, output = '';
    const timer = setTimeout(() => reject(new Error('isolated startup timeout')), 15000);
    child = spawn(process.execPath, ['-e', `
      const cfg = require('./lib/config');
      const automation = require('./lib/automation-settings').defaults();
      cfg.saveSettings({ tg_chat_id: '-10042', paused: true, accounts: [{ username: 'alice', fetch_count: 10, check_interval: 300 }], automation },
        { auth_token: '', ct0: '', tg_bot_token: '', ai_api_key: '' });
      const outbox = require('./lib/outbox').createOutbox(require('./lib/store'), 200);
      outbox.configureHistory(automation); outbox.baseline('alice', ['100']);
      const destination = 'a'.repeat(64);
      outbox.capture('alice', [{id:'101',text:'AI synthetic <img src=x onerror=alert(1)>',url:'https://x.com/alice/status/101'}],destination,null,'102',{
        targets:[{destination,chat_id:'-10042',thread_id:7}],
        filtered:[{id:'102',reason:'excluded-keyword',tweet:{id:'102',text:'Filtered synthetic item'}}]
      });
      outbox.prepareRoutes('alice',['101'],destination,[{kind:'text',text:'Part one'},{kind:'text',text:'Part two'}]);
      outbox.acknowledgeRoutePart('alice','101',destination,0);
      outbox.routeError('alice','101',destination,'Synthetic delivery failure');
      require('./lib/alerts').createAlerts(require('./lib/store')).observe('collection:alice',{active:true,kind:'collection'},
        {...cfg.getConfig(),automation:{...automation,alerts:{...automation.alerts,enabled:true,failure_threshold:1}}});
      const server = require('./server').startServer(0,'127.0.0.1');
      server.once('listening',()=>process.stdout.write(JSON.stringify({smokePort:server.address().port})+'\\n'));
    `], { cwd: root, env: { ...process.env, DATA_DIR: path.join(temporary, 'data'), TW_RUNTIME_MODE: 'development',
      PUBLIC_ORIGIN: '', TRUST_PROXY_TOKEN: '', NODE_ENV: 'test' }, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', (chunk) => {
      output = (output + chunk.toString()).slice(-16384);
      token ||= output.match(/首次设置令牌[^\n]*?([a-f0-9]{48})/)?.[1];
      port ||= Number(output.match(/"smokePort":(\d+)/)?.[1]);
      if (token && port) { clearTimeout(timer); resolve({ token, base: 'http://127.0.0.1:' + port }); }
    });
    let errors = '';
    child.stderr.on('data', (chunk) => { errors = (errors + chunk.toString()).slice(-3000); });
    child.on('error', () => { clearTimeout(timer); reject(new Error('isolated process failed')); });
    child.on('exit', () => { clearTimeout(timer); if (!port) reject(new Error('isolated process exited: ' + errors)); });
  });
}

async function main() {
  const { token, base } = await start();
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'zh-CN' });
  const blocked = [], errors = [];
  let held = null;
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== base || /^\/api\/(test|inspect|list)\//.test(url.pathname)) { blocked.push(url.origin + url.pathname); return route.abort(); }
    if (url.pathname === '/api/rules/preview' && !held) { held = route; return; }
    return route.continue();
  });
  const page = await context.newPage(); page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(base); await page.locator('#auth-token-wrap').waitFor({ state: 'visible' });
  await page.locator('#auth-pw').fill(password); await page.locator('#auth-pw2').fill(password);
  await page.locator('#auth-setup-token').fill(token); await page.locator('#auth-submit').click();
  await page.locator('#dash').waitFor({ state: 'visible' });
  await selectSettingsTab(page, 'sources');
  const source = page.locator('.acct-row').first();
  await revealSettingsControl(page, source.locator('[data-role=include]'));
  await source.locator('[data-role=include]').fill('AI');
  await source.locator('.rule-preview textarea').fill('AI synthetic');
  await source.getByRole('button', { name: '预演当前规则' }).click();
  await page.waitForFunction(() => document.querySelector('.rule-preview .query-result').textContent.includes('正在预演'));
  // Request is delayed, while actual editor remains enabled.
  await source.locator('[data-role=exclude]').fill('AI');
  assert(held, 'preview request captured');
  const submitted = held.request().postDataJSON();
  await held.continue();
  await page.waitForFunction(() => document.querySelector('.rule-preview .query-result').textContent.includes('会发送'));
  const staleResult = await source.locator('.rule-preview .query-result').textContent();
  assert.equal(await source.locator('[data-role=exclude]').inputValue(), 'AI');
  assert.match(staleResult, /符合当前筛选规则/);
  // Same editor, recompute correct verdict to prove mismatch.
  await source.getByRole('button', { name: '预演当前规则' }).click();
  await page.waitForFunction(() => document.querySelector('.rule-preview .query-result').textContent.includes('命中了排除关键词'));
  const currentResult = await source.locator('.rule-preview .query-result').textContent();
  assert.deepEqual(blocked, []); assert.deepEqual(errors, []);
  const evidence = {submittedFilters:submitted.filters, currentExclude:'AI', staleResult, currentResult, externalRequests:blocked.length};
  const resultPath = process.env.AUDIT_RESULT_PATH || path.join(artifacts, 'api-preview-stale-result.json');
  fs.writeFileSync(resultPath, JSON.stringify(evidence,null,2), { flag: 'wx', mode: 0o600 });
  console.log(JSON.stringify(evidence));
}
main().catch((error) => { console.error(error.stack); process.exitCode = 1; }).finally(async () => {
  if (browser) await browser.close().catch(() => {});
  if (child && child.exitCode === null) await new Promise((resolve) => { child.once('exit', resolve); child.kill('SIGKILL'); });
  fs.rmSync(temporary, { recursive: true, force: true });
});
