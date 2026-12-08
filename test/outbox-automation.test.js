'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createOutbox } = require('../lib/outbox');
const { defaults } = require('../lib/automation-settings');
const { destination } = require('../lib/delivery-policy');
const A = 'a'.repeat(64), B = 'b'.repeat(64);
const targets = [{ destination: A, chat_id: '-1001', thread_id: 42 }, { destination: B, chat_id: '-1002' }];
const parts = [{ kind: 'text', text: 'Complete original' }, { kind: 'photo', url: 'https://pbs.twimg.com/media/example.jpg' }];
const tweet = (id = '2') => ({ id, text: `Original body ${id}`, author_username: 'alice', url: `https://x.com/alice/status/${id}` });

function fixture() {
  const files = new Map();
  const store = {
    readState: (name) => files.has(name) ? { status: 'ok', value: structuredClone(files.get(name)) } : { status: 'missing' },
    writeJSON: (name, value) => files.set(name, structuredClone(value)),
  };
  const load = () => { const box = createOutbox(store, 200); box.configureHistory(defaults()); box.flush(); return box; };
  return { files, store, box: load(), reload: load };
}
function capture(box, source, ids = ['2'], selected = targets) {
  if (!box.get(source)) box.baseline(source, ['1']);
  box.capture(source, ids.map(tweet), selected[0].destination, null, ids.at(-1), { targets: selected });
}
function complete(box, source, id, target, content = parts) {
  const plan = box.prepareRoutes(source, [id], target, content);
  for (let index = plan.next; index < plan.parts.length; index++) box.acknowledgeRoutePart(source, id, target, index);
  box.completeRoute(source, id, target);
}
function workerFixture(store, cfg, getSecrets, sendTweetPart) {
  const status = { accounts: {} };
  const paths = Object.fromEntries(['worker', 'store', 'config', 'twscrape', 'telegram', 'state', 'runtime', 'translation', 'alerts']
    .map((name) => [name, require.resolve(`../lib/${name}`)]));
  const saved = new Map(Object.values(paths).map((path) => [path, require.cache[path]]));
  const put = (name, exports) => { const path = paths[name]; require.cache[path] = { id: path, filename: path, loaded: true, exports }; };
  put('store', store);
  put('config', { LIMITS: { MAX_SENT: 200 }, getConfig: () => cfg, getSecrets,
    validRevision: (value) => Number.isSafeInteger(value) && value >= 0 });
  put('twscrape', { fetchTweets: async () => { throw new Error('no X call permitted'); } });
  put('telegram', { planTweet: (item) => [{ kind: 'text', text: `id:${item.id}` }], sendTweetPart });
  put('state', { getStatus: () => status, setStatus: (patch) => Object.assign(status, patch),
    setAccount: (source, patch) => { status.accounts[source] = { ...(status.accounts[source] || {}), ...patch }; },
    pruneAccounts() {}, addPush() {}, pushHistory() {}, log() {} });
  put('runtime', { blocked: () => null, status: () => ({ mode: 'live' }) });
  put('translation', { translateTweet: async () => { throw new Error('no AI call permitted'); } });
  put('alerts', { createAlerts: () => ({ observe() {}, async dispatch() {}, list: () => [] }) });
  delete require.cache[paths.worker];
  return { worker: require('../lib/worker'), status, restore() {
    for (const [path, previous] of saved) {
      if (previous) require.cache[path] = previous; else delete require.cache[path];
    }
  } };
}

test('two targets keep independent progress, frozen topics and completion history across restart', () => {
  const { box, reload, files } = fixture();
  capture(box, 'alice');
  complete(box, 'alice', '2', A);
  box.prepareRoutes('alice', ['2'], B, parts);
  box.acknowledgeRoutePart('alice', '2', B, 0);
  box.routeError('alice', '2', B, 'temporary transport failure');
  const restarted = reload();
  const pending = restarted.get('alice').pending[0];
  assert.equal(pending.routes[0].done, true);
  assert.equal(pending.routes[0].thread_id, 42);
  assert.equal(pending.routes[1].delivery.next, 1);
  assert.equal(restarted.messages().items[0].status, 'failed');
  restarted.messageAction('alice|2', 'retry');
  assert.equal(restarted.get('alice').pending[0].routes[1].delivery.next, 1, 'retry must preserve confirmed text');
  restarted.acknowledgeRoutePart('alice', '2', B, 1);
  restarted.completeRoute('alice', '2', B);
  assert.equal(restarted.get('alice').pending.length, 0);
  const history = reload().messages().items[0];
  assert.equal(history.status, 'sent');
  assert.deepEqual(history.targets.map((target) => target.status), ['sent', 'sent']);
  assert.deepEqual(new Set(files.get('delivery_state.json').delivered.map((item) => item.destination)), new Set([A, B]));
});

test('overlapping sources share one target confirmation without acknowledging the other target', () => {
  const { box, reload } = fixture();
  capture(box, 'alice');
  capture(box, 'list:123', ['2'], [targets[0]]);
  box.prepareRoutes('alice', ['2'], A, parts);
  box.acknowledgeRoutePart('list:123', '2', A, 0);
  capture(box, 'replies:alice', ['2'], [targets[0]]);
  assert.equal(box.get('replies:alice').pending[0].routes[0].delivery.next, 1);
  const restarted = reload();
  restarted.acknowledgeRoutePart('alice', '2', A, 1);
  restarted.completeRoute('alice', '2', A);
  assert.equal(restarted.get('list:123').pending.length, 0);
  assert.equal(restarted.get('replies:alice').pending.length, 0);
  assert.equal(restarted.get('alice').pending[0].routes[1].done, false);
  capture(restarted, 'bob', ['2'], [targets[0]]);
  assert.equal(restarted.get('bob').pending.length, 0, 'late duplicate must not send again');
  assert.equal(restarted.messages({ source: 'bob' }).items[0].status, 'duplicate');
});

test('digest membership and one shared multipart cursor survive restart and a source removal', () => {
  const { box, reload, files } = fixture();
  capture(box, 'alice', ['2', '3'], [targets[0]]);
  capture(box, 'list:123', ['3'], [targets[0]]);
  box.prepareRoutes('alice', ['2', '3'], A, parts);
  box.acknowledgeRoutePart('alice', '2', A, 0);
  box.prune(new Set(['list:123']));
  const restarted = reload();
  const route = restarted.get('list:123').pending[0].routes[0];
  assert.deepEqual(route.batch, ['2', '3']);
  assert.equal(route.delivery.next, 1);
  restarted.acknowledgeRoutePart('list:123', '3', A, 1);
  restarted.completeRoute('list:123', '3', A);
  assert.equal(restarted.get('list:123').pending.length, 0);
  assert.deepEqual(new Set(files.get('delivery_state.json').delivered.map((entry) => entry.id)), new Set(['2', '3']));
  restarted.prune(new Set(['list:123']));
  assert.equal(restarted.get('alice'), null, 'the deleted source is removed once its shared frozen batch finishes');
});

test('skipping one item in a frozen digest skips its shared batch with explicit history', () => {
  const { box, reload, files } = fixture();
  capture(box, 'alice', ['2', '3'], [targets[0]]);
  box.prepareRoutes('alice', ['2', '3'], A, parts);
  box.acknowledgeRoutePart('alice', '2', A, 0);
  box.messageAction('alice|3', 'skip');
  const restarted = reload();
  assert.equal(restarted.get('alice').pending.length, 0);
  assert.deepEqual(restarted.messages().items.map((item) => item.status), ['skipped', 'skipped']);
  assert.equal((files.get('delivery_state.json').delivered || []).length, 0, 'skipping must not forge remote acknowledgements');
  for (const item of restarted.messages().items) {
    assert.equal(item.targets[0].next, 1);
    assert.equal(item.targets[0].status, 'skipped');
  }
});

test('skip on several targets retains every affected source history in one transaction', () => {
  const { box, reload } = fixture();
  capture(box, 'alice');
  capture(box, 'bob', ['2'], [targets[0]]);
  box.messageAction('alice|2', 'skip');
  const restarted = reload();
  assert.equal(restarted.get('alice').pending.length, 0);
  assert.equal(restarted.get('bob').pending.length, 0);
  assert.deepEqual(new Set(restarted.messages({ status: 'skipped' }).items.map((item) => item.source)), new Set(['alice', 'bob']));
});

test('failed capture atomically retains the old checkpoint and withholds new history until flush', () => {
  const { box, store, files, reload } = fixture();
  box.baseline('alice', ['1']);
  const before = structuredClone(files.get('delivery_state.json'));
  const write = store.writeJSON;
  store.writeJSON = () => { throw new Error('synthetic fsync failure'); };
  assert.throws(() => box.capture('alice', [tweet('2')], A, null, '3', {
    targets: [targets[0]], filtered: [{ id: '3', tweet: tweet('3'), reason: 'excluded-keyword' }],
  }), { code: 'OUTBOX_WRITE' });
  assert.deepEqual(files.get('delivery_state.json'), before);
  assert.equal(box.ready(), false);
  assert.equal(reload().get('alice').watermark, '1');
  assert.equal(reload().messages().items.length, 0);
  store.writeJSON = write;
  box.flush();
  const restarted = reload();
  assert.equal(restarted.get('alice').acquisitionWatermark, '3');
  assert.equal(restarted.get('alice').pending[0].id, '2');
  assert.equal(restarted.messages({ status: 'filtered' }).items[0].text, tweet('3').text);
});

test('failed route acknowledgement blocks mutations and a flush preserves exactly the accepted cursor', () => {
  const { box, store, reload } = fixture();
  capture(box, 'alice', ['2'], [targets[0]]);
  capture(box, 'bob', ['2'], [targets[0]]);
  box.prepareRoutes('alice', ['2'], A, parts);
  const write = store.writeJSON;
  store.writeJSON = () => { throw new Error('synthetic disk failure'); };
  assert.throws(() => box.acknowledgeRoutePart('alice', '2', A, 0), { code: 'OUTBOX_WRITE' });
  assert.equal(box.ready(), false);
  assert.throws(() => box.messageAction('alice|2', 'skip'), /未落盘/);
  assert.throws(() => box.routeError('alice', '2', A, 'later failure'), /未落盘/);
  assert.equal(reload().get('alice').pending[0].routes[0].delivery.next, 0);
  store.writeJSON = write;
  box.flush();
  const restarted = reload();
  for (const source of ['alice', 'bob']) assert.equal(restarted.get(source).pending[0].routes[0].delivery.next, 1);
});

test('final acknowledgement, removal and history commit atomically after a write failure', () => {
  const { box, store, files, reload } = fixture();
  capture(box, 'alice', ['2'], [targets[0]]);
  box.prepareRoutes('alice', ['2'], A, parts);
  box.acknowledgeRoutePart('alice', '2', A, 0);
  box.acknowledgeRoutePart('alice', '2', A, 1);
  const before = structuredClone(files.get('delivery_state.json'));
  const write = store.writeJSON;
  store.writeJSON = () => { throw new Error('synthetic fsync failure'); };
  assert.throws(() => box.completeRoute('alice', '2', A), { code: 'OUTBOX_WRITE' });
  assert.deepEqual(files.get('delivery_state.json'), before);
  const old = reload();
  assert.equal(old.get('alice').pending[0].routes[0].delivery.next, 2);
  assert.equal(old.messages({ status: 'sent' }).items.length, 0);
  store.writeJSON = write;
  box.flush();
  const restarted = reload();
  assert.equal(restarted.get('alice').pending.length, 0);
  assert.equal(restarted.messages({ status: 'sent' }).items.length, 1);
  assert.equal(files.get('delivery_state.json').delivered[0].id, '2');
});

test('invalid persisted completion flags cannot hide unconfirmed target delivery', () => {
  for (const corrupt of [
    (route) => { route.done = true; },
    (route) => { route.skipped = true; },
  ]) {
    const { box, files, reload } = fixture();
    capture(box, 'alice');
    const saved = files.get('delivery_state.json');
    corrupt(saved.accounts.alice.pending[0].routes[0]);
    const before = structuredClone(saved);
    assert.throws(reload, { code: 'DATA_CORRUPT' });
    assert.deepEqual(files.get('delivery_state.json'), before);
  }
});

test('digest members cannot disagree on their persisted cursor, contents or membership', () => {
  for (const corrupt of [
    (route) => { route.delivery.next = 1; },
    (route) => { route.delivery.parts[0].text = 'unrelated replacement'; },
    (route) => { route.batch = ['3']; },
  ]) {
    const { box, files, reload } = fixture();
    capture(box, 'alice', ['2', '3'], [targets[0]]);
    box.prepareRoutes('alice', ['2', '3'], A, parts);
    const saved = files.get('delivery_state.json');
    corrupt(saved.accounts.alice.pending[1].routes[0]);
    assert.throws(reload, { code: 'DATA_CORRUPT' });
  }
});

test('history search and retention preserve pending records while bounding completed records', (t) => {
  let now = 2_000_000_000_000;
  t.mock.method(Date, 'now', () => now);
  const { box, reload } = fixture();
  box.configureHistory({ history_days: 1, history_limit: 100 });
  capture(box, 'alice', ['2'], [targets[0]]);
  complete(box, 'alice', '2', A);
  capture(box, 'bob', ['3'], [targets[0]]);
  now += 2 * 86400e3;
  capture(box, 'alice', ['4'], [targets[0]]);
  complete(box, 'alice', '4', A);
  const restarted = reload();
  assert.equal(restarted.messages({ status: 'sent' }).items.length, 1);
  assert.equal(restarted.messages({ source: 'bob', status: 'pending', q: 'Original body 3' }).total, 1);
  assert.equal(restarted.messages({ q: 'missing' }).total, 0);
  assert.equal(restarted.messages({ from: now, to: now }).items[0].id, '4');
});

test('idle history reads hide expired rows and a maintenance flush removes them without expiring pending items', (t) => {
  let now = 2_000_000_000_000;
  t.mock.method(Date, 'now', () => now);
  const { box, files, store } = fixture();
  box.configureHistory({ history_days: 1, history_limit: 100 });
  capture(box, 'alice', ['2'], [targets[0]]);
  complete(box, 'alice', '2', A);
  capture(box, 'bob', ['3'], [targets[0]]);
  box.baseline('carol', ['1']);
  box.capture('carol', [], A, null, '4', {
    targets: [targets[0]], filtered: [{ id: '4', tweet: tweet('4'), reason: 'excluded-keyword' }],
  });
  assert.equal(files.get('delivery_state.json').history.length, 2);
  now += 2 * 86400e3;
  assert.equal(box.messages({ status: 'sent' }).total, 0);
  assert.equal(box.messages({ status: 'filtered' }).total, 0, 'the old disposition fallback must not resurrect expired records');
  assert.equal(box.messages({ status: 'pending' }).total, 1);
  assert.equal(files.get('delivery_state.json').history.length, 2, 'reading alone does not mutate durable state');
  box.flush();
  assert.equal(files.get('delivery_state.json').history.length, 0);
  const restarted = createOutbox(store, 200);
  restarted.configureHistory({ history_days: 1, history_limit: 100 });
  restarted.flush();
  assert.equal(restarted.messages().total, 1);
  assert.equal(restarted.messages().items[0].id, '3');
});

test('history count limits include disposition fallbacks while pending messages remain outside the cap', () => {
  const { box, files } = fixture();
  box.configureHistory({ history_days: 30, history_limit: 100 });
  box.baseline('alice', ['1']);
  const filtered = Array.from({ length: 120 }, (_, index) => {
    const id = String(index + 2);
    return { id, tweet: tweet(id), reason: 'excluded-keyword' };
  });
  box.capture('alice', [tweet('122')], A, null, '122', { targets: [targets[0]], filtered });
  assert.equal(files.get('delivery_state.json').history.length, 100);
  assert.equal(files.get('delivery_state.json').accounts.alice.dispositions.length, 120);
  assert.equal(box.messages({ status: 'filtered' }).total, 100);
  assert.equal(box.messages({ status: 'pending' }).total, 1);
  assert.equal(box.messages().total, 101);
});

test('large history previews obey the byte budget without truncating pending originals', () => {
  const { box, files } = fixture();
  box.configureHistory({ history_days: 30, history_limit: 5000 });
  box.baseline('alice', ['1']);
  const filtered = Array.from({ length: 400 }, (_, index) => {
    const id = String(index + 2);
    return { id, tweet: { ...tweet(id), text: '中文'.repeat(1000) }, reason: 'excluded-keyword' };
  });
  const original = { ...tweet('402'), text: '完整待发送正文'.repeat(5000) };
  box.capture('alice', [original], A, null, '402', { targets: [targets[0]], filtered });
  const saved = files.get('delivery_state.json');
  assert.ok(saved.history.length > 0 && saved.history.length < 400);
  assert.ok(Buffer.byteLength(JSON.stringify(saved.history)) <= 512 * 1024);
  assert.equal(saved.accounts.alice.pending[0].text, original.text);
  const visible = box.messages({ status: 'pending' }).items[0];
  assert.equal(visible.id, '402');
  assert.ok(visible.text.length <= 2000, 'only the history presentation is shortened');
});

test('retention write failure blocks delivery until the pending cleanup is durable', (t) => {
  let now = 2_000_000_000_000;
  t.mock.method(Date, 'now', () => now);
  const { box, files, store } = fixture();
  box.configureHistory({ history_days: 1, history_limit: 100 });
  capture(box, 'alice', ['2'], [targets[0]]);
  complete(box, 'alice', '2', A);
  now += 2 * 86400e3;
  const write = store.writeJSON;
  store.writeJSON = () => { throw new Error('synthetic cleanup fsync failure'); };
  assert.throws(() => box.flush(), { code: 'OUTBOX_WRITE' });
  assert.equal(box.ready(), false);
  assert.equal(files.get('delivery_state.json').history.length, 1);
  store.writeJSON = write;
  box.flush();
  assert.equal(box.ready(), true);
  assert.equal(files.get('delivery_state.json').history.length, 0);
});

test('worker blocks an old queue under a different bot and resumes its frozen target after restoring that bot', async () => {
  const { box, files, store } = fixture();
  const oldSecrets = { auth_token: '', ct0: '', tg_bot_token: 'old-synthetic-bot' };
  let secrets = { ...oldSecrets, tg_bot_token: 'different-synthetic-bot' };
  const target = { chat_id: '-1001', thread_id: 42 };
  target.destination = destination(target, oldSecrets);
  capture(box, 'alice', ['2'], [target]);
  const config = { tg_chat_id: '-9999', paused: false, revision: 1, automation: defaults(),
    accounts: [{ username: 'alice', check_interval: 300, fetch_count: 10 }] };
  const status = { accounts: {} }, sends = [];
  const paths = Object.fromEntries(['worker', 'store', 'config', 'twscrape', 'telegram', 'state', 'runtime', 'translation', 'alerts']
    .map((name) => [name, require.resolve(`../lib/${name}`)]));
  const saved = new Map(Object.values(paths).map((path) => [path, require.cache[path]]));
  const put = (name, exports) => { const path = paths[name]; require.cache[path] = { id: path, filename: path, loaded: true, exports }; };
  put('store', store);
  put('config', { LIMITS: { MAX_SENT: 200 }, getConfig: () => config, getSecrets: () => secrets });
  put('twscrape', { fetchTweets: async () => { throw new Error('no X call permitted'); } });
  put('telegram', { planTweet: () => parts, sendTweetPart: async (request) => { sends.push(request); return { ok: true }; } });
  put('state', { getStatus: () => status, setStatus: (patch) => Object.assign(status, patch),
    setAccount: (source, patch) => { status.accounts[source] = { ...(status.accounts[source] || {}), ...patch }; },
    pruneAccounts() {}, addPush() {}, pushHistory() {}, log() {} });
  put('runtime', { blocked: () => null, status: () => ({ mode: 'live' }) });
  put('translation', { translateTweet: async () => { throw new Error('no AI call permitted'); } });
  put('alerts', { createAlerts: () => ({ observe() {}, async dispatch() {}, list: () => [] }) });
  delete require.cache[paths.worker];
  try {
    const worker = require('../lib/worker');
    await worker.tick();
    assert.equal(sends.length, 0);
    const blocked = files.get('delivery_state.json').accounts.alice.pending[0];
    assert.equal(blocked.routes[0].done, false);
    assert.match(blocked.routes[0].error, /Bot/);
    secrets = oldSecrets;
    await worker.tick();
    assert.equal(sends.length, parts.length);
    for (const send of sends) {
      assert.equal(send.chatId, '-1001', 'a changed default chat cannot redirect captured messages');
      assert.equal(send.threadId, 42);
      assert.equal(send.botToken, oldSecrets.tg_bot_token);
    }
    assert.equal(files.get('delivery_state.json').accounts.alice.pending.length, 0);
  } finally {
    for (const [path, previous] of saved) {
      if (previous) require.cache[path] = previous; else delete require.cache[path];
    }
  }
});

test('one failed target retains its FIFO while another target drains and never repeats after recovery', async () => {
  const { box, files, store } = fixture();
  const secrets = { auth_token: '', ct0: '', tg_bot_token: 'synthetic-bot' };
  const selected = [{ chat_id: '-1001' }, { chat_id: '-1002' }]
    .map((target) => ({ ...target, destination: destination(target, secrets) }));
  capture(box, 'alice', ['2', '3'], selected);
  const cfg = { tg_chat_id: '9', paused: false, revision: 1, automation: defaults(),
    accounts: [{ username: 'alice', check_interval: 300, fetch_count: 10 }] };
  const requests = [];
  let broken = true;
  const harness = workerFixture(store, cfg, () => secrets, async (request) => {
    requests.push({ chat: request.chatId, text: request.part.text });
    return broken && request.chatId === '-1001'
      ? { ok: false, permanent: true, description: 'synthetic permission error' } : { ok: true };
  });
  try {
    await harness.worker.tick();
    assert.deepEqual(requests.filter((item) => item.chat === '-1002').map((item) => item.text), ['id:2', 'id:3']);
    assert.deepEqual(requests.filter((item) => item.chat === '-1001').map((item) => item.text), ['id:2']);
    const saved = files.get('delivery_state.json');
    assert.equal(saved.accounts.alice.pending.length, 2);
    assert.equal(saved.accounts.alice.acquisitionWatermark, '3');
    assert.equal(saved.accounts.alice.pending[0].routes[0].done, false);
    assert.equal(saved.accounts.alice.pending[1].routes[1].done, true);
    broken = false;
    await harness.worker.tick();
    assert.deepEqual(requests.filter((item) => item.chat === '-1002').map((item) => item.text), ['id:2', 'id:3']);
    assert.deepEqual(requests.filter((item) => item.chat === '-1001').map((item) => item.text), ['id:2', 'id:2', 'id:3']);
    assert.equal(files.get('delivery_state.json').accounts.alice.pending.length, 0);
  } finally { harness.restore(); }
});

test('pause and configuration changes preserve an in-flight confirmation and prevent later target requests', async () => {
  for (const action of ['pause', 'config-change']) {
    const { box, files, store } = fixture();
    const secrets = { auth_token: '', ct0: '', tg_bot_token: 'synthetic-bot' };
    const selected = [{ chat_id: '-1001' }, { chat_id: '-1002' }]
      .map((target) => ({ ...target, destination: destination(target, secrets) }));
    capture(box, 'alice', ['2'], selected);
    const cfg = { tg_chat_id: '9', paused: false, revision: 1, automation: defaults(),
      accounts: [{ username: 'alice', check_interval: 300, fetch_count: 10 }] };
    let started, release;
    const began = new Promise((resolve) => { started = resolve; });
    const response = new Promise((resolve) => { release = resolve; });
    const sends = [];
    const harness = workerFixture(store, cfg, () => secrets, async (request) => {
      sends.push(request.chatId); started(); return response;
    });
    try {
      const tick = harness.worker.tick();
      await began;
      if (action === 'pause') {
        cfg.paused = true;
        harness.worker.setPaused(true);
      } else {
        cfg.revision = 2;
        harness.worker.configChanged(2);
      }
      release({ ok: true });
      await tick;
      assert.deepEqual(sends, ['-1001'], action);
      const routes = files.get('delivery_state.json').accounts.alice.pending[0].routes;
      assert.equal(routes[0].done, true, 'a completed request must be confirmed despite the stop');
      assert.equal(routes[0].delivery.next, 1);
      assert.equal(routes[1].done, false);
      assert.equal(routes[1].delivery, undefined);
    } finally { release({ ok: true }); harness.restore(); }
  }
});

test('Telegram bot rate limiting blocks all target lanes until the shared backoff expires', async () => {
  const { box, files, store } = fixture();
  const secrets = { auth_token: '', ct0: '', tg_bot_token: 'synthetic-bot' };
  const selected = [{ chat_id: '-1001' }, { chat_id: '-1002' }]
    .map((target) => ({ ...target, destination: destination(target, secrets) }));
  capture(box, 'alice', ['2', '3'], selected);
  const cfg = { tg_chat_id: '9', paused: false, revision: 1, automation: defaults(),
    accounts: [{ username: 'alice', check_interval: 300, fetch_count: 10 }] };
  const sends = [];
  const harness = workerFixture(store, cfg, () => secrets, async (request) => {
    sends.push(request.chatId);
    return { ok: false, rateLimited: true, retryAfter: 60, description: 'synthetic flood limit' };
  });
  try {
    await harness.worker.tick();
    await harness.worker.tick();
    assert.deepEqual(sends, ['-1001']);
    const pending = files.get('delivery_state.json').accounts.alice.pending;
    assert.equal(pending.length, 2);
    for (const item of pending) for (const route of item.routes) assert.equal(route.done, false);
    assert.equal(pending[0].routes[1].delivery, undefined);
  } finally { harness.restore(); }
});

test('explicit retry can bind an old empty bot to its original topic and reconcile shared confirmations', () => {
  const { box, reload } = fixture();
  const target = { chat_id: '-100', thread_id: 71 };
  const bind = (bot) => ({ ...target, destination: destination(target, { tg_bot_token: bot }) });
  const empty = bind(''), ready = bind('configured');
  capture(box, 'alice', ['2', '3'], [empty]);
  capture(box, 'bob', ['2', '3'], [empty]);
  box.prepareRoutes('alice', ['2', '3'], empty.destination, parts);
  capture(box, 'carol', ['2'], [ready]);
  complete(box, 'carol', '2', ready.destination);
  assert.equal(box.messageAction('alice|3', 'retry', { botToken: 'configured', chatId: 'other' }).firstBotBound, true);
  const restarted = reload();
  for (const source of ['alice','bob']) {
    const record = restarted.get(source);
    assert.ok(record.sent.includes('2'));
    assert.deepEqual(record.pending.map((item) => item.id), ['3']);
    assert.equal(record.pending[0].routes[0].destination, ready.destination);
    assert.equal(record.pending[0].routes[0].thread_id, target.thread_id);
  }
  assert.deepEqual(restarted.messageAction('alice|3', 'retry', { botToken: 'another', chatId: '-100' }), { ok: true });
  assert.equal(restarted.get('alice').pending[0].routes[0].destination, ready.destination);
  complete(restarted, 'alice', '3', ready.destination);
  assert.equal(reload().get('bob').pending.length, 0);
});

test('legacy recovery verifies the empty credential fingerprint against the original chat', () => {
  const { box, reload } = fixture();
  const chatId = '-100';
  const old = destination({ chat_id: chatId }, { tg_bot_token: '' });
  box.baseline('alice', ['1']);
  box.capture('alice', [tweet('2')], old, null, '2');
  box.prepareDelivery('alice', '2', parts);
  assert.deepEqual(box.messageAction('alice|2', 'retry', { botToken: 'first', chatId: '-200' }), { ok: true });
  assert.equal(box.get('alice').pending[0].routes, undefined);
  assert.equal(box.messageAction('alice|2', 'retry', { botToken: 'first', chatId }).firstBotBound, true);
  assert.deepEqual(reload().get('alice').pending[0].routes[0].delivery.parts, parts);
});
