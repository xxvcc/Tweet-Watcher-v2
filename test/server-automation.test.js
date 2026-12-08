'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { defaults } = require('../lib/automation-settings');
const { destination } = require('../lib/delivery-policy');

async function fixture(t, { automation = defaults(), mode = 'development', tweets = [], send } = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'tw-automation-api-'));
  const listeners = new Map([process.stdout, process.stderr].map((stream) => [stream, new Set(stream.listeners('error'))]));
  const env = new Map(['DATA_DIR', 'TW_RUNTIME_MODE', 'PUBLIC_ORIGIN', 'TRUST_PROXY_TOKEN'].map((key) => [key, process.env[key]]));
  process.env.DATA_DIR = directory; process.env.TW_RUNTIME_MODE = mode;
  delete process.env.PUBLIC_ORIGIN; delete process.env.TRUST_PROXY_TOKEN;
  const names = ['../server', '../lib/store', '../lib/config', '../lib/auth', '../lib/state', '../lib/worker', '../lib/runtime', '../lib/twscrape', '../lib/translation', '../lib/telegram', '../lib/ai-usage'];
  const modules = new Map(names.map((name) => { const id = require.resolve(name); return [id, require.cache[id]]; }));
  for (const id of modules.keys()) delete require.cache[id];
  const inject = (name, exports) => { const id = require.resolve(name); require.cache[id] = { id, filename: id, loaded: true, exports }; };
  const calls = { collections: 0, sends: [], summaries: 0 };
  const telegram = require('../lib/telegram');
  inject('../lib/telegram', { ...telegram, async sendTweetPart(request) { calls.sends.push(request); return send ? send(request) : { ok: true }; },
    async sendMessage(request) { calls.sends.push(request); return { ok: true }; } });
  inject('../lib/twscrape', { async fetchTweets(request) {
    calls.collections++;
    const page = typeof tweets === 'function' ? tweets(request) : tweets;
    return { ok: true, tweets: page, coverage: { complete: true, reachedSince: true, exhausted: true,
      newestId: page.length ? page.reduce((a, b) => BigInt(a.id) > BigInt(b.id) ? a : b).id : null } };
  } });
  inject('../lib/translation', { async translateTweet() { throw new Error('Unexpected AI call'); },
    async summarizeTweets() { calls.summaries++; return { ok: false, code: 'REQUEST_FAILED' }; } });
  const store = require('../lib/store'), config = require('../lib/config');
  const secrets = { auth_token: 'synthetic-auth', ct0: 'synthetic-ct0', tg_bot_token: 'synthetic-bot', ai_api_key: 'synthetic-ai' };
  config.saveSettings({ tg_chat_id: '1', paused: true, revision: 1, accounts: [{ username: 'alice', check_interval: 30, fetch_count: 10 }],
    automation, ai_model: 'synthetic-model' }, secrets);
  const box = require('../lib/outbox').createOutbox(store, 200); box.configureHistory(automation); box.baseline('alice', ['1'], '1');
  store.writeJSON('password.json', { hash: '$2b$12$' + 'A'.repeat(53), input_policy: 'utf8-72-v1' });
  const state = require('../lib/state'); t.mock.method(state, 'log', () => {});
  const auth = require('../lib/auth');
  const headers = { cookie: `tw_sess=${auth.makeSession()}; tw_csrf=synthetic-csrf`, 'x-csrf': 'synthetic-csrf', 'content-type': 'application/json' };
  const { app } = require('../server');
  let worker = require('../lib/worker');
  const server = app.listen(0, '127.0.0.1'); await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const nativeFetch = global.fetch;
  t.mock.method(global, 'fetch', (url, options) => {
    if (!String(url).startsWith(base + '/')) throw new Error('External network forbidden in automation tests');
    return nativeFetch(url, options);
  });
  t.after(async () => {
    server.closeAllConnections(); await new Promise((resolve) => server.close(resolve));
    for (const [id, value] of modules) { if (value) require.cache[id] = value; else delete require.cache[id]; }
    for (const [stream, original] of listeners) for (const listener of stream.listeners('error')) {
      if (!original.has(listener)) stream.removeListener('error', listener);
    }
    for (const [key, value] of env) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
    fs.rmSync(directory, { recursive: true, force: true });
  });
  return { directory, store, config, calls, box, secrets,
    get worker() { return worker; },
    reload() { delete require.cache[require.resolve('../lib/worker')]; worker = require('../lib/worker'); },
    get: (url, extra = {}) => fetch(base + url, { headers: { ...headers, ...extra } }),
    post: (url, body, extra = {}) => fetch(base + url, { method: 'POST', headers: { ...headers, ...extra }, body: JSON.stringify(body) }),
    resume() { config.saveConfig({ ...config.getConfig(), paused: false }); worker.setPaused(false); },
    seed(items, targets = [{ chat_id: '1' }]) {
      box.capture('alice', items, destination({ chat_id: '1' }, secrets), null, items.at(-1).id,
        { targets: targets.map((target) => ({ ...target, destination: destination(target, secrets) })) });
    },
  };
}

test('new APIs enforce session and CSRF; preview is offline and explains draft filters', async (t) => {
  const h = await fixture(t);
  for (const url of ['/api/messages', '/api/alerts', '/api/ai/usage']) assert.equal((await h.get(url, { cookie: '' })).status, 401);
  const body = { text: 'Hello AI', kind: 'original', filters: { exclude: ['AI'] } };
  assert.equal((await h.post('/api/rules/preview', body, { 'x-csrf': '' })).status, 403);
  const result = await h.post('/api/rules/preview', body);
  assert.equal(result.status, 200); const value = await result.json();
  assert.equal(value.matched, false); assert.equal(value.reason, 'excluded-keyword');
  assert.match(value.parts[0].text, /Hello AI/);
  assert.equal((await h.post('/api/rules/preview', { ...body, filters: { include: [] } })).status, 200);
  assert.equal((await h.post('/api/rules/preview', { ...body, collect: true })).status, 400);
  assert.equal(h.calls.collections, 0); assert.equal(h.calls.sends.length, 0);
});

test('message history and queue actions survive reload and require pause plus explicit confirmation', async (t) => {
  const h = await fixture(t); h.seed([{ id: '2', text: 'A searchable item' }]);
  let response = await h.get('/api/messages?q=searchable');
  const item = (await response.json()).items[0]; assert.equal(item.status, 'pending');
  assert.equal((await h.post('/api/messages/action', { key: item.key, action: 'skip' })).status, 400);
  assert.equal((await h.post('/api/messages/action', { key: '__proto__|2', action: 'skip', confirmation: true })).status, 404);
  assert.equal((await h.post('/api/messages/action', { key: item.key, action: 'retry', confirmation: true }, { 'x-csrf': '' })).status, 403);
  h.resume();
  assert.equal((await h.post('/api/messages/action', { key: item.key, action: 'skip', confirmation: true })).status, 409);
  h.config.saveConfig({ ...h.config.getConfig(), paused: true }); h.worker.setPaused(true);
  assert.equal((await h.post('/api/messages/action', { key: item.key, action: 'skip', confirmation: true })).status, 200);
  h.reload(); assert.equal(h.worker.getMessages({ status: 'skipped' }).items[0].id, '2');
  assert.equal(h.store.readState('delivery_state.json').value.accounts.alice.acquisitionWatermark, '2');
  assert.equal(h.calls.sends.length, 0);
});

test('automation route updates validate references and AI key binding atomically', async (t) => {
  const h = await fixture(t);
  const before = h.store.readState('config.json').value;
  const bad = await h.post('/api/config', { config_revision: 1, accounts: [{ username: 'alice', target_ids: ['missing'] }] });
  assert.equal(bad.status, 400); assert.deepEqual(h.store.readState('config.json').value, before);
  const automation = defaults(); automation.targets = [{ id: 'tech', chat_id: '-100', thread_id: 7 }];
  automation.groups = [{ id: 'team', target_ids: ['tech'] }];
  let response = await h.post('/api/config', { config_revision: 1, automation, accounts: [{ username: 'alice', group_id: 'team', delivery_mode: 'urgent' }] });
  assert.equal(response.status, 200); assert.equal(h.config.getConfig().accounts[0].group_id, 'team');
  automation.digest.ai = true;
  response = await h.post('/api/config', { config_revision: h.config.getConfig().revision, automation,
    ai_base_url: 'https://another.invalid/v1', clear_ai_api_key: true });
  assert.equal(response.status, 400);
});

test('pending deletion requires the exact current message identities for every removed source', async (t) => {
  let now = Date.parse('2026-12-06T12:00:00Z');
  t.mock.method(Date, 'now', () => now);
  const automation = defaults();
  automation.quiet_hours = { enabled: true, timezone: 'UTC', start: '00:01', end: '23:59' };
  let newest = '3';
  const h = await fixture(t, { mode: 'live', automation,
    tweets: ({ username }) => username === 'bob' ? [{ id: newest, text: 'New capture', author_username: 'bob' }] : [] });
  h.config.saveConfig({ ...h.config.getConfig(), accounts: ['alice', 'bob'].map((username) => ({ username, check_interval: 30 })) });
  h.box.baseline('bob', ['1'], '1');
  h.seed([{ id: '2', text: 'Pending before the edit' }]);
  const proposal = { accounts: [], config_revision: h.config.getConfig().revision };
  const remove = (token) => h.post('/api/config', { ...proposal, discard_removed_pending: token });

  const original = await remove();
  assert.equal(original.status, 409);
  const first = await original.json();
  assert.deepEqual(first.removed_pending, [{ source_key: 'alice', pendingCount: 1 }]);
  h.resume(); await h.worker.tick();
  const stale = await remove(first.removal_token);
  assert.equal(stale.status, 409);
  const second = await stale.json();
  assert.deepEqual(second.removed_pending, [...first.removed_pending, { source_key: 'bob', pendingCount: 1 }]);

  h.config.saveConfig({ ...h.config.getConfig(), paused: true }); h.worker.setPaused(true);
  assert.equal(h.worker.messageAction('bob|3', 'skip', true).ok, true);
  newest = '4'; now += 31000;
  h.resume(); await h.worker.tick();
  const sameCounts = await remove(second.removal_token);
  assert.equal(sameCounts.status, 409);
  const third = await sameCounts.json();
  assert.deepEqual(third.removed_pending, second.removed_pending);
  assert.notEqual(third.removal_token, second.removal_token);
  assert.deepEqual(h.worker.getDiagnostics().pendingCounts, { alice: 1, bob: 1 });
  assert.equal((await remove(third.removal_token)).status, 200);
  await h.worker.tick();
  assert.deepEqual(h.store.readState('delivery_state.json').value.accounts, {});
  assert.equal(h.calls.sends.length, 0);
});

for (const failure of ['rename', 'directory-fsync']) {
  test(`source removal cannot discard a pending capture after a real ${failure} failure`, async (t) => {
    const h = await fixture(t, { mode: 'live', tweets: [{ id: '2', text: 'Retain this captured message' }] });
    h.resume();
    const queuePath = path.join(h.directory, 'delivery_state.json');
    let renamed = false, injected = false;
    const originalRename = fs.renameSync, originalFsync = fs.fsyncSync;
    const rename = t.mock.method(fs, 'renameSync', (...args) => {
      if (!injected && failure === 'rename' && args[1] === queuePath) {
        injected = true;
        throw Object.assign(new Error('synthetic queue rename failure'), { code: 'EIO' });
      }
      const result = originalRename(...args);
      if (args[1] === queuePath) renamed = true;
      return result;
    });
    const fsync = t.mock.method(fs, 'fsyncSync', (fd) => {
      if (!injected && failure === 'directory-fsync' && renamed && fs.fstatSync(fd).isDirectory()) {
        injected = true;
        throw Object.assign(new Error('synthetic queue directory fsync failure'), { code: 'EIO' });
      }
      return originalFsync(fd);
    });
    await h.worker.tick();
    rename.mock.restore(); fsync.mock.restore();
    assert.equal(injected, true, 'the intended queue persistence boundary must be reached');
    assert.equal(h.calls.sends.length, 0);
    assert.equal(h.worker.getDiagnostics().pendingCounts.alice, 0, 'committed counts alone hide the candidate');
    assert.equal(h.worker.getDiagnostics().outboxReady, false);
    const visible = JSON.parse(fs.readFileSync(queuePath, 'utf8'));
    assert.equal(visible.accounts.alice.pending.length, failure === 'directory-fsync' ? 1 : 0);
    const savedConfig = h.config.getConfig();
    for (const accounts of [[], [{ username: 'alice', timeline_mode: 'replies' }]]) {
      for (const discard_removed_pending of [false, true]) {
        const response = await h.post('/api/config', { config_revision: savedConfig.revision, accounts, discard_removed_pending });
        assert.equal(response.status, 503);
        assert.equal((await response.json()).code, 'OUTBOX_NOT_READY');
        assert.deepEqual(h.config.getConfig(), savedConfig);
      }
    }

    // Recover while paused so the pending count can be checked before delivery.
    h.config.saveConfig({ ...savedConfig, paused: true }); h.worker.setPaused(true);
    await h.worker.tick();
    assert.equal(h.worker.getDiagnostics().outboxReady, true);
    assert.equal(h.worker.getDiagnostics().pendingCounts.alice, 1);
    const response = await h.post('/api/config', { config_revision: savedConfig.revision, accounts: [] });
    assert.equal(response.status, 409);
    assert.equal((await response.json()).code, 'PENDING_REMOVAL_REQUIRES_CONFIRMATION');
    assert.equal(h.calls.sends.length, 0);

    h.resume(); await h.worker.tick();
    assert.equal(h.calls.sends.length, 1);
    assert.match(h.calls.sends[0].part.text, /Retain this captured message/);
    assert.equal(h.worker.getDiagnostics().pendingCounts.alice, 0);
    assert.equal(h.worker.getMessages({ status: 'sent' }).items[0].id, '2');
  });
}

test('quiet hours retain captured messages, then deliver frozen targets after a route edit', async (t) => {
  let now = Date.parse('2026-12-06T15:00:00Z'); t.mock.method(Date, 'now', () => now);
  const automation = defaults(); automation.quiet_hours.enabled = true;
  const h = await fixture(t, { automation, mode: 'live', tweets: [{ id: '2', text: 'Quiet capture' }] });
  h.resume(); await h.worker.tick(); assert.equal(h.calls.sends.length, 0);
  assert.equal(h.store.readState('delivery_state.json').value.accounts.alice.acquisitionWatermark, '2');
  h.config.saveConfig({ ...h.config.getConfig(), tg_chat_id: '999' }); h.reload();
  now = Date.parse('2026-12-07T00:00:00Z'); await h.worker.tick();
  assert.equal(h.calls.sends.length, 1); assert.equal(h.calls.sends[0].chatId, '1');
  assert.equal(h.worker.getMessages({ status: 'sent' }).items.length, 1);
});

test('scheduled digest freezes members, falls back without AI, and restart continues confirmed parts', async (t) => {
  let now = Date.parse('2026-12-06T04:01:00Z'); t.mock.method(Date, 'now', () => now);
  const automation = defaults(); automation.digest = { enabled: true, interval_minutes: 60, max_items: 20, ai: true };
  let fail = true;
  const h = await fixture(t, { automation, mode: 'live', tweets: Array.from({ length: 9 }, (_, i) => ({ id: String(i + 2), text: 'x'.repeat(800) })),
    send: () => h.calls.sends.length === 2 && fail ? { ok: false, permanent: true } : { ok: true } });
  h.resume(); await h.worker.tick(); assert.equal(h.calls.sends.length, 0);
  now = Date.parse('2026-12-06T05:00:00Z'); await h.worker.tick();
  assert.equal(h.calls.summaries, 1); assert.equal(h.calls.sends.length, 2);
  const captured = h.store.readState('delivery_state.json').value.accounts.alice.pending;
  assert.equal(captured[0].routes[0].delivery.next, 1); assert.equal(captured[0].routes[0].batch.length, 9);
  assert.match(h.calls.sends[0].part.text, /9 条资讯汇总/);
  fail = false; h.reload(); await h.worker.tick();
  assert.equal(h.calls.sends.length, 3); assert.equal(h.calls.summaries, 1);
  assert.equal(h.store.readState('delivery_state.json').value.accounts.alice.pending.length, 0);
  assert.equal(h.worker.getMessages({ status: 'sent' }).items.length, 9);
});
