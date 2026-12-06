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
const { api, selectSettingsTab, revealSettingsControl } = require('./simulation/browser.cjs');
const root = path.resolve(__dirname, '..');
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
  browser = await chromium.launch({ headless: true,
    ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}), args: ['--no-sandbox'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'zh-CN' });
  const blocked = [], errors = [], calls = [];
  let holdNextPreview = false, heldPreview;
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== base || /^\/api\/(test|inspect|list)\//.test(url.pathname)) { blocked.push(url.origin + url.pathname); return route.abort(); }
    calls.push({ path: url.pathname, method: route.request().method() });
    if (url.pathname === '/api/rules/preview' && holdNextPreview) {
      holdNextPreview = false; heldPreview = route; return;
    }
    return route.continue();
  });
  const page = await context.newPage(); page.on('pageerror', (error) => errors.push(error.message));
  page.on('response', (response) => { if (response.status() >= 500) errors.push('HTTP ' + response.status() + ' ' + new URL(response.url()).pathname); });
  await page.goto(base); await page.locator('#auth-token-wrap').waitFor({ state: 'visible' });
  await page.locator('#auth-pw').fill(password); await page.locator('#auth-pw2').fill(password);
  await page.locator('#auth-setup-token').fill(token); await page.locator('#auth-submit').click();
  await page.locator('#dash').waitFor({ state: 'visible' });
  const pauseResponse = page.waitForResponse((response) => response.url().endsWith('/api/control'));
  await page.locator('#btn-pause-queue').click(); assert.equal((await pauseResponse).status(), 200);
  await page.locator('#btn-refresh-messages').click(); await page.locator('.message-card').first().waitFor();
  assert.equal(await page.locator('.message-card').count(), 2);
  assert.equal(await page.locator('#message-result img').count(), 0);
  assert.match(await page.locator('#message-result').textContent(), /<img src=x onerror=alert\(1\)>/);
  assert.match(await page.locator('#message-result').textContent(), /已确认 1\/2/);
  await page.locator('#message-from').fill('2000-01-01'); await page.locator('#message-to').fill('2000-01-02');
  await page.locator('#btn-search-messages').click();
  await page.waitForFunction(() => document.querySelector('#message-result').textContent.includes('没有符合条件'));
  await page.locator('#message-from').fill(''); await page.locator('#message-to').fill('');
  await page.locator('#message-status').selectOption('failed'); await page.locator('#btn-search-messages').click();
  await page.waitForFunction(() => document.querySelectorAll('.message-card').length === 1);
  const retryResponse = page.waitForResponse((response) => response.url().endsWith('/api/messages/action'));
  await page.getByRole('button', { name: '恢复投递', exact: true }).click(); assert.equal((await retryResponse).status(), 200);
  await page.locator('#message-status').selectOption('partial'); await page.locator('#btn-search-messages').click();
  await page.waitForFunction(() => document.querySelector('#message-result').textContent.includes('已确认 1/2'));
  page.once('dialog', (dialog) => { assert.match(dialog.message(), /所在摘要/); dialog.accept(); });
  const skipResponse = page.waitForResponse((response) => response.url().endsWith('/api/messages/action'));
  await page.getByRole('button', { name: '跳过', exact: true }).click(); assert.equal((await skipResponse).status(), 200);
  await page.locator('#message-status').selectOption(''); await page.locator('#btn-search-messages').click();
  await page.waitForFunction(() => document.querySelector('#message-result').textContent.includes('已跳过'));
  await page.locator('#alerts-details summary').click(); await page.locator('#btn-refresh-alerts').click();
  await page.waitForFunction(() => document.querySelector('#alerts-result').textContent.includes('来源连续采集失败'));
  page.once('dialog', (dialog) => { assert.match(dialog.message(), /后续检查仍可能/); dialog.accept(); });
  const dismissResponse = page.waitForResponse((response) => response.url().endsWith('/api/alerts/dismiss'));
  await page.getByRole('button', { name: '取消待发提醒', exact: true }).click(); assert.equal((await dismissResponse).status(), 200);
  await page.waitForFunction(() => document.querySelector('#alerts-result').textContent.includes('已取消待发通知'));

  await page.locator('#btn-settings').click(); await selectSettingsTab(page, 'delivery');
  await page.locator('#btn-add-target').click();
  const target = page.locator('.target-row').first();
  await target.locator('[data-role=id]').fill('tech'); await target.locator('[data-role=label]').fill('技术资讯');
  await target.locator('[data-role=chat_id]').fill('-100123'); await target.locator('[data-role=thread_id]').fill('77');
  await page.locator('#btn-add-group').click();
  const group = page.locator('.group-row').first();
  await group.locator('[data-role=id]').fill('research'); await group.locator('[data-role=label]').fill('研究来源');
  await group.locator('[data-role=group_target]').check();
  await page.locator('#quiet-enabled').check(); await page.locator('#quiet-start').fill('23:00'); await page.locator('#quiet-end').fill('07:30');
  await page.locator('#digest-enabled').check(); await page.locator('#digest-interval').fill('30');
  await page.locator('#alerts-enabled').check(); await page.locator('#alerts-target').selectOption('tech');
  await page.locator('#history-days').fill('14'); await page.locator('#history-limit').fill('800');
  await page.locator('#btn-add-glossary').click();
  await page.locator('.glossary-row [data-role=source]').fill('checkpoint'); await page.locator('.glossary-row [data-role=target]').fill('检查点');
  await page.locator('#ai-input-price').fill('0.5'); await page.locator('#ai-output-price').fill('1.5');
  await page.locator('#btn-refresh-usage').click(); await page.waitForFunction(() => document.querySelector('#ai-usage-result').textContent.includes('请求次数'));
  await selectSettingsTab(page, 'sources');
  const source = page.locator('.acct-row').first();
  await revealSettingsControl(page, source.locator('[data-role=group_id]')); await source.locator('[data-role=group_id]').selectOption('research');
  await source.locator('[data-role=delivery_mode]').selectOption('digest');
  await revealSettingsControl(page, source.locator('[data-role=include]')); await source.locator('[data-role=include]').fill('AI');
  await source.locator('.rule-preview textarea').fill('AI synthetic <img src=x onerror=alert(1)>');
  const configPosts = calls.filter((call) => call.path === '/api/config' && call.method === 'POST').length;
  await source.getByRole('button', { name: '预演当前规则' }).click();
  await page.waitForFunction(() => document.querySelector('.rule-preview .query-result').textContent.includes('会发送'));
  assert.equal(calls.filter((call) => call.path === '/api/config' && call.method === 'POST').length, configPosts);
  assert.equal(await source.locator('.rule-preview img').count(), 0);
  // A delayed response must never describe the edited draft as the submitted rules.
  holdNextPreview = true;
  await source.getByRole('button', { name: '预演当前规则' }).click();
  await page.waitForFunction(() => document.querySelector('.rule-preview .query-result').textContent.includes('正在预演'));
  await source.locator('[data-role=exclude]').fill('AI');
  assert(heldPreview);
  assert.equal(await source.locator('.rule-preview .query-result').isVisible(), false);
  const oldResponse = page.waitForResponse((response) => response.url().endsWith('/api/rules/preview'));
  await heldPreview.continue(); await (await oldResponse).finished();
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(await source.locator('.rule-preview .query-result').textContent(), '');
  await source.getByRole('button', { name: '预演当前规则' }).click();
  await page.waitForFunction(() => document.querySelector('.rule-preview .query-result').textContent.includes('命中了排除关键词'));
  await source.locator('.rule-preview textarea').fill('AI synthetic edited sample');
  assert.equal(await source.locator('.rule-preview .query-result').isVisible(), false);
  await source.getByRole('button', { name: '预演当前规则' }).click();
  await page.waitForFunction(() => document.querySelector('.rule-preview .query-result').textContent.includes('命中了排除关键词'));
  await source.locator('[data-role=preview-kind]').selectOption('quote');
  assert.equal(await source.locator('.rule-preview .query-result').isVisible(), false);
  await source.locator('[data-role=exclude]').fill('synthetic'); await source.getByRole('button', { name: '预演当前规则' }).click();
  await page.waitForFunction(() => document.querySelector('.rule-preview .query-result').textContent.includes('命中了排除关键词'));
  const saveResponse = page.waitForResponse((response) => response.url().endsWith('/api/config') && response.request().method() === 'POST');
  await page.locator('#btn-save').click(); assert.equal((await saveResponse).status(), 200);
  await page.waitForFunction(() => document.querySelector('#settings-save-state').dataset.state === 'saved');
  const config = (await api(page, '/api/config')).body;
  assert.equal(config.automation.targets[0].thread_id, 77); assert.equal(config.automation.groups[0].target_ids[0], 'tech');
  assert.equal(config.accounts[0].group_id, 'research'); assert.equal(config.accounts[0].delivery_mode, 'digest');
  assert.equal(config.automation.quiet_hours.start, '23:00'); assert.equal(config.automation.digest.interval_minutes, 30);
  assert.deepEqual(config.automation.ai.glossary, [{ source: 'checkpoint', target: '检查点' }]);
  assert.equal(config.automation.ai.input_price_per_million, 0.5);
  await page.waitForFunction(() => document.querySelector('#toast').classList.contains('hidden'));

  async function layout() {
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'no page horizontal overflow');
    assert.equal(await page.locator('.drawer').evaluate((node) => node.scrollWidth <= node.clientWidth), true, 'no drawer horizontal overflow');
  }
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: width === 1440 ? 1000 : 844 });
    await selectSettingsTab(page, 'delivery'); await layout();
    await page.locator('.drawer-body').evaluate((node) => { node.scrollTop = 0; });
    await page.screenshot({ path: path.join(artifacts, 'settings-' + width + '.png'), animations: 'disabled' });
    await page.locator('#settings-close').click(); await layout();
    await page.locator('.message-center').evaluate((node) => node.scrollIntoView({ block: 'start' }));
    await page.screenshot({ path: path.join(artifacts, 'messages-' + width + '.png'), animations: 'disabled' });
    await page.locator('#btn-settings').click();
  }
  assert.deepEqual(blocked, []); assert.deepEqual(errors, []);
  fs.writeFileSync(path.join(artifacts, 'result.json'), JSON.stringify({ ok: true, viewports: [1440,390,320], actualBackend: true,
    externalRequests: 0, capabilities: ['routing-config','quiet-digest-config','glossary-pricing','rule-preview','history-search','multipart-retry','skip','alerts','alert-dismissal','usage'], screenshots: 6 }, null, 2));
  console.log(JSON.stringify({ ok: true, artifacts, screenshots: 6, externalRequests: 0 }));
}

main().catch((error) => { console.error(error.stack); process.exitCode = 1; }).finally(async () => {
  if (browser) await browser.close().catch(() => {});
  if (child && child.exitCode === null) await new Promise((resolve) => { child.once('exit', resolve); child.kill('SIGKILL'); });
  fs.rmSync(temporary, { recursive: true, force: true });
});
