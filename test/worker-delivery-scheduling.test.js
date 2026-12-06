'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createOutbox } = require('../lib/outbox');
const { defaults } = require('../lib/automation-settings');
const { destination } = require('../lib/delivery-policy');

const BEFORE_QUIET = Date.parse('2026-12-06T13:59:59Z');
const IN_QUIET = Date.parse('2026-12-06T14:00:01Z');
const AFTER_QUIET = Date.parse('2026-12-07T00:00:00Z');
const parts = [{ kind: 'text', text: 'first' }, { kind: 'text', text: 'second' }];
const emptyPage = () => ({ ok: true, tweets: [], coverage: { complete: true, reachedSince: true, exhausted: true, newestId: null } });
function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

function fixture(t, { legacy = false, frozen = true, accounts = ['alice'], enrichment = 'off', quiet = true,
  collect = async () => emptyPage(), inspect, translate, send = async () => ({ ok: true }), dispatch = async () => {},
  config: patch = {}, beforeTimeout } = {}) {
  let now = BEFORE_QUIET;
  t.mock.method(Date, 'now', () => now);
  t.mock.method(global, 'setTimeout', (fn, delay) => {
    queueMicrotask(() => { beforeTimeout?.(delay, (value) => { now = value; }); fn(); });
    return 0;
  });
  const files = new Map();
  const store = {
    readState: (name) => files.has(name) ? { status: 'ok', value: structuredClone(files.get(name)) } : { status: 'missing' },
    writeJSON: (name, value) => files.set(name, structuredClone(value)),
  };
  const secrets = { auth_token: 'synthetic-auth', ct0: 'synthetic-csrf', tg_bot_token: 'synthetic-bot' };
  const cfg = { tg_chat_id: '1', paused: false, persisted: true, revision: 1, enrichment_mode: enrichment,
    accounts: accounts.map((username) => ({ username, fetch_count: 10, check_interval: 30 })), automation: defaults(), ...patch };
  cfg.automation.quiet_hours.enabled = quiet;
  const target = { chat_id: '1', destination: destination({ chat_id: '1' }, secrets) };
  const box = createOutbox(store, 200);
  for (const username of accounts) box.baseline(username, ['1'], '1');
  box.capture('alice', [{ id: '2', text: 'Original captured text' }], target.destination, null, '2', legacy ? {} : { targets: [target] });
  if (frozen) {
    if (legacy) box.prepareDelivery('alice', '2', parts);
    else box.prepareRoutes('alice', ['2'], target.destination, parts);
  }
  const status = { accounts: {} }, sent = [], logs = [];
  const mocks = {
    store,
    config: { LIMITS: { MAX_SENT: 200 }, getConfig: () => cfg, getSecrets: () => secrets, validRevision: Number.isSafeInteger },
    runtime: { blocked: () => null, status: () => ({ mode: 'live' }) },
    state: { getStatus: () => status, setStatus: (patch) => Object.assign(status, patch),
      setAccount(key, patch) { status.accounts[key] = { ...status.accounts[key], ...patch }; },
      log: (line) => logs.push(line), pruneAccounts() {}, pushHistory() {}, addPush() {} },
    twscrape: { fetchTweets: collect, ...(inspect ? { inspectTweet: inspect } : {}) },
    telegram: { planTweet: () => parts, async sendTweetPart(request) {
      sent.push({ text: request.part.text, at: now });
      return send(request, (value) => { now = value; });
    } },
    translation: { translateTweet: translate || (async () => { throw new Error('unexpected AI'); }) },
    alerts: { createAlerts: () => ({ observe() {}, dispatch }) },
  };
  const cached = new Map();
  for (const [name, exports] of Object.entries(mocks)) {
    const id = require.resolve('../lib/' + name); cached.set(id, require.cache[id]);
    require.cache[id] = { id, filename: id, loaded: true, exports };
  }
  const id = require.resolve('../lib/worker'); cached.set(id, require.cache[id]); delete require.cache[id];
  const worker = require(id);
  t.after(() => { for (const [id, previous] of cached) { if (previous) require.cache[id] = previous; else delete require.cache[id]; } });
  return { cfg, files, worker, sent, logs, box, target, setNow(value) { now = value; },
    pending: () => files.get('delivery_state.json').accounts.alice.pending,
    plan: () => { const item = files.get('delivery_state.json').accounts.alice.pending[0]; return legacy ? item.delivery : item.routes[0].delivery; } };
}

for (const legacy of [false, true]) {
  const kind = legacy ? 'legacy' : 'routed';
  test(`${kind} multipart delivery acknowledges an in-flight success but defers the next part until quiet hours end`, async (t) => {
    const f = fixture(t, { legacy, send: async (_request, setNow) => { setNow(IN_QUIET); return { ok: true }; } });
    await f.worker.tick();
    assert.deepEqual(f.sent.map((item) => item.text), ['first']);
    assert.equal(f.plan().next, 1, 'successful in-flight part must remain durable');
    f.setNow(AFTER_QUIET);
    await f.worker.tick();
    assert.deepEqual(f.sent.map((item) => item.text), ['first', 'second']);
    assert.equal(f.pending().length, 0);
  });

  test(`${kind} transient retry observes a quiet-hours boundary crossed during its delay`, async (t) => {
    let failures = true;
    const f = fixture(t, { legacy, beforeTimeout: (delay, setNow) => { if (delay === 2000) setNow(IN_QUIET); },
      send: async () => failures ? { ok: false, description: 'synthetic transient failure' } : { ok: true } });
    await f.worker.tick();
    assert.equal(f.sent.length, 1);
    assert.equal(f.plan().next, 0);
    failures = false; f.setNow(AFTER_QUIET);
    await f.worker.tick();
    assert.deepEqual(f.sent.map((item) => item.text), ['first', 'first', 'second']);
    assert.equal(f.pending().length, 0);
  });

  test(`${kind} AI preparation crossing into quiet hours freezes the plan without starting a send`, async (t) => {
    let translations = 0, f;
    f = fixture(t, { legacy, frozen: false, config: { ai_translation_enabled: true },
      translate: async () => { translations++; f.setNow(IN_QUIET); return { ok: true, text: '合成译文' }; } });
    await f.worker.tick();
    assert.equal(translations, 1);
    assert.equal(f.sent.length, 0);
    assert.equal(f.plan().next, 0);
    f.setNow(AFTER_QUIET);
    await f.worker.tick();
    assert.equal(translations, 1, 'resume reuses the frozen plan');
    assert.equal(f.pending().length, 0);
  });

  test(`${kind} detail preparation crossing into quiet hours does not start its first send`, async (t) => {
    let details = 0, f;
    f = fixture(t, { legacy, frozen: false, enrichment: 'detail', inspect: async () => {
      details++; f.setNow(IN_QUIET); return { ok: true, tweets: [] };
    } });
    await f.worker.tick();
    assert.equal(details, 1);
    assert.equal(f.sent.length, 0);
    assert.equal(f.plan().next, 0);
    f.setNow(AFTER_QUIET);
    await f.worker.tick();
    assert.equal(details, 1);
    assert.equal(f.pending().length, 0);
  });
}

test('an urgent source keeps its explicit quiet-hours exception for every part', async (t) => {
  const f = fixture(t, { send: async (_request, setNow) => { setNow(IN_QUIET); return { ok: true }; } });
  f.cfg.accounts[0].delivery_mode = 'urgent';
  await f.worker.tick();
  assert.deepEqual(f.sent.map((item) => item.text), ['first', 'second']);
  assert.equal(f.pending().length, 0);
});

for (const enrichment of ['detail', 'thread']) {
  test(`frozen plans with ${enrichment} enabled send while the first source is still collecting`, async (t) => {
    const collected = deferred(), collecting = deferred(), delivered = deferred();
    const order = [];
    const f = fixture(t, { enrichment, quiet: false, accounts: ['alice', 'bob'],
      collect: async ({ username }) => { order.push('collect:' + username); if (username === 'alice') { collecting.resolve(); await collected.promise; } return emptyPage(); },
      inspect: async () => { throw new Error('a frozen plan must not need X details'); },
      send: async (request) => { order.push('send:' + request.part.text); if (request.part.text === 'second') delivered.resolve(); return { ok: true }; } });
    const task = f.worker.tick();
    try {
      await collecting.promise; await delivered.promise;
      assert.equal(f.sent.length, 2, 'collection has not yet been released');
      assert.equal(order.includes('collect:bob'), false);
    } finally { collected.resolve(); await task; }
    assert.equal(f.pending().length, 0);
    assert.deepEqual(order.filter((event) => event.startsWith('collect:')), ['collect:alice', 'collect:bob']);
  });
}

test('collection can finish during a prepared send and then prepare queued items without a second tick', async (t) => {
  const collecting = deferred(), releaseCollection = deferred(), sending = deferred(), releaseSend = deferred();
  const collected = [], inspected = [];
  let activeX = 0, maxX = 0;
  const f = fixture(t, { enrichment: 'detail', quiet: false, accounts: ['alice', 'bob'],
    collect: async ({ username }) => {
      activeX++; maxX = Math.max(maxX, activeX); collected.push(username);
      if (username === 'alice') { collecting.resolve(); await releaseCollection.promise; }
      activeX--; return emptyPage();
    },
    inspect: async ({ id }) => { activeX++; maxX = Math.max(maxX, activeX); inspected.push(id); activeX--; return { ok: true, tweets: [] }; },
    send: async (request) => { if (request.part.text === 'first' && !sending.done) { sending.done = true; sending.resolve(); await releaseSend.promise; } return { ok: true }; },
  });
  // A second source needs preparation, while alice can already send.
  f.box.capture('bob', [{ id: '3', text: 'Needs optional details' }], f.target.destination, null, '3', { targets: [f.target] });
  const task = f.worker.tick();
  try {
    await collecting.promise; await sending.promise;
    assert.deepEqual(inspected, []);
    releaseCollection.resolve();
    // Let acquisition finish and promote the still-running delivery flight.
    for (let i = 0; i < 20; i++) await Promise.resolve();
    assert.deepEqual(collected, ['alice', 'bob']);
    assert.deepEqual(inspected, []);
  } finally { releaseCollection.resolve(); releaseSend.resolve(); await task; }
  assert.equal(maxX, 1);
  assert.deepEqual(inspected, ['3']);
  assert.equal(f.files.get('delivery_state.json').accounts.bob.pending.length, 0);
  assert.equal(f.sent.length, 4);
  assert.equal(f.logs.some((line) => /采集器忙/.test(line)), false);
});

test('promotion after the prepared queue round still drains newly eligible items when alerts finish', async (t) => {
  const releaseCollection = deferred(), alertStarted = deferred(), releaseAlert = deferred();
  let dispatches = 0, details = 0;
  const f = fixture(t, { enrichment: 'detail', quiet: false, accounts: ['alice', 'bob'],
    collect: async () => { await releaseCollection.promise; return emptyPage(); },
    inspect: async () => { details++; return { ok: true, tweets: [] }; },
    dispatch: async () => { if (++dispatches === 1) { alertStarted.resolve(); await releaseAlert.promise; } },
  });
  f.box.capture('bob', [{ id: '3', text: 'Queued after frozen plan' }], f.target.destination, null, '3', { targets: [f.target] });
  const task = f.worker.tick();
  try {
    await alertStarted.promise;
    assert.equal(f.sent.length, 2);
    releaseCollection.resolve();
    for (let i = 0; i < 20; i++) await Promise.resolve();
    assert.equal(details, 0, 'the prepared flight is already dispatching alerts');
  } finally { releaseCollection.resolve(); releaseAlert.resolve(); await task; }
  assert.equal(details, 1);
  assert.equal(f.files.get('delivery_state.json').accounts.bob.pending.length, 0);
  assert.equal(f.sent.length, 4);
});

for (const action of ['pause', 'configuration']) {
  test(`a ${action} change during an early prepared send acknowledges it and cancels every later part`, async (t) => {
    const sendStarted = deferred(), releaseSend = deferred(), releaseCollection = deferred();
    const f = fixture(t, { enrichment: 'thread', quiet: false, collect: async () => { await releaseCollection.promise; return emptyPage(); },
      send: async () => { sendStarted.resolve(); await releaseSend.promise; return { ok: true }; } });
    const task = f.worker.tick();
    try {
      await sendStarted.promise;
      if (action === 'pause') { f.cfg.paused = true; f.worker.setPaused(true); }
      else { f.cfg.revision++; f.worker.configChanged(f.cfg.revision, { paused: false }); }
    } finally { releaseSend.resolve(); releaseCollection.resolve(); await task; }
    assert.equal(f.sent.length, 1);
    assert.equal(f.plan().next, 1);
    if (action === 'pause') { f.cfg.paused = false; f.worker.setPaused(false); }
    await f.worker.tick();
    assert.deepEqual(f.sent.map((item) => item.text), ['first', 'second']);
    assert.equal(f.pending().length, 0);
  });
}
