'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createOutbox } = require('../lib/outbox');
const { defaults } = require('../lib/automation-settings');
const { destination } = require('../lib/delivery-policy');
const { splitText } = require('../lib/telegram');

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
  collect = async () => emptyPage(), inspect, translate, summarize, send = async () => ({ ok: true }), dispatch = async () => {},
  config: patch = {}, beforeTimeout, observe = () => {} } = {}) {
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
    telegram: { planTweet: () => parts, splitText, async sendTweetPart(request) {
      sent.push({ text: request.part.text, at: now });
      return send(request, (value) => { now = value; });
    } },
    translation: { translateTweet: translate || (async () => { throw new Error('unexpected AI'); }), ...(summarize ? { summarizeTweets: summarize } : {}) },
    alerts: { createAlerts: () => ({ observe, observeBacklogs() {}, dispatch }) },
  };
  const cached = new Map();
  for (const [name, exports] of Object.entries(mocks)) {
    const id = require.resolve('../lib/' + name); cached.set(id, require.cache[id]);
    require.cache[id] = { id, filename: id, loaded: true, exports };
  }
  const id = require.resolve('../lib/worker'); cached.set(id, require.cache[id]); delete require.cache[id];
  const worker = require(id);
  t.after(() => { for (const [id, previous] of cached) { if (previous) require.cache[id] = previous; else delete require.cache[id]; } });
  return { cfg, secrets, status, files, worker, sent, logs, box, target, setNow(value) { now = value; },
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

const diagnosticRecords = (logs, event) => logs.filter((line) => line.includes(`"event":"${event}"`))
  .map((line) => JSON.parse(line.slice(line.indexOf('{'))));

for (const legacy of [false, true]) {
  const kind = legacy ? 'legacy' : 'routed';
  for (const scenario of [
    { name: 'timeout', result: { ok: false, code: 'TIMEOUT', diagnostics: { elapsedMs: 15002, requests: 1, cacheHit: false } }, outcome: 'error' },
    { name: 'HTTP rejection', result: { ok: false, code: 'REQUEST_FAILED', diagnostics: { elapsedMs: 82, requests: 1, cacheHit: false, httpStatus: 429 } }, outcome: 'error' },
    { name: 'backoff skip', result: { ok: false, skipped: true, code: 'BACKOFF', diagnostics: { elapsedMs: 0, requests: 0, cacheHit: false, retryAfterMs: 59100 } }, outcome: 'skipped' },
    { name: 'language skip', result: { ok: false, skipped: true, code: 'NO_TRANSLATION_NEEDED', diagnostics: { elapsedMs: 0, requests: 0, cacheHit: false } }, outcome: 'skipped' },
    { name: 'successful cache hit', result: { ok: true, text: '合成译文', diagnostics: { elapsedMs: 0, requests: 0, cacheHit: true } }, outcome: 'success' },
  ]) {
    test(`${kind} delivery records a correlated ${scenario.name} without treating preparation as delivery`, async (t) => {
      const f = fixture(t, { legacy, frozen: false, quiet: false, config: { ai_translation_enabled: true },
        translate: async () => scenario.result });
      await f.worker.tick();
      const start = diagnosticRecords(f.logs, 'ai_start'), result = diagnosticRecords(f.logs, 'ai_result');
      assert.equal(start.length, 1); assert.equal(result.length, 1);
      assert.equal(start[0].operationId, result[0].operationId);
      assert.equal(start[0].target, f.target.destination.slice(0, 12));
      assert.equal(result[0].target, start[0].target);
      assert.equal(result[0].source, 'alice'); assert.deepEqual(result[0].tweetIds, ['2']);
      assert.equal(result[0].purpose, 'translation'); assert.equal(result[0].outcome, scenario.outcome);
      assert.equal(result[0].code, scenario.result.code || 'SUCCESS');
      assert.equal(result[0].decision, scenario.outcome === 'success' ? 'prepare_translation' : 'prepare_original');
      for (const [key, value] of Object.entries(scenario.result.diagnostics)) assert.equal(result[0][key], value);
      assert.equal(f.pending().length, 0);
      assert.doesNotMatch(f.logs.join('\n'), /Original captured text|合成译文/);
    });
  }

  test(`${kind} delivery records a disabled translation without calling AI`, async (t) => {
    const f = fixture(t, { legacy, frozen: false, quiet: false, config: { ai_translation_enabled: false } });
    await f.worker.tick();
    const [result] = diagnosticRecords(f.logs, 'ai_result');
    assert.equal(result.code, 'DISABLED'); assert.equal(result.requests, 0);
    assert.equal(result.decision, 'prepare_original'); assert.equal(f.pending().length, 0);
  });

  test(`${kind} frozen-plan recovery does not translate or log another AI result`, async (t) => {
    let attempts = 0, translations = 0, failed = true;
    const f = fixture(t, { legacy, frozen: false, quiet: false, config: { ai_translation_enabled: true },
      translate: async () => { translations++; return { ok: true, text: '合成译文' }; },
      send: async () => { attempts++; return failed ? { ok: false, permanent: true } : { ok: true }; } });
    await f.worker.tick();
    assert.equal(attempts, 1); assert.equal(f.plan().next, 0);
    assert.equal(diagnosticRecords(f.logs, 'ai_result').length, 1);
    failed = false; await f.worker.tick();
    assert.equal(translations, 1); assert.equal(f.pending().length, 0);
    assert.equal(diagnosticRecords(f.logs, 'ai_result').length, 1);
  });

  for (const action of ['pause', 'configuration']) {
    test(`${kind} AI logs a discarded result after ${action} changes and preserves the queue`, async (t) => {
      let f;
      f = fixture(t, { legacy, frozen: false, quiet: false, config: { ai_translation_enabled: true },
        translate: async () => {
          if (action === 'pause') { f.cfg.paused = true; f.worker.setPaused(true); }
          else { f.cfg.revision++; f.worker.configChanged(f.cfg.revision, { paused: false }); }
          return { ok: true, text: '合成译文' };
        } });
      await f.worker.tick();
      const [result] = diagnosticRecords(f.logs, 'ai_result');
      assert.equal(result.code, 'SUCCESS'); assert.equal(result.decision, 'discarded');
      assert.equal(f.sent.length, 0); assert.equal(f.pending().length, 1);
      assert.equal(f.plan(), undefined);
    });
  }

  for (const unexpected of [false, true]) {
    test(`${kind} AI ${unexpected ? 'exception' : 'invalid diagnostics'} cannot leak provider data through logs`, async (t) => {
      const sensitive = 'synthetic-private-key https://private.invalid/provider echoed-body';
      const f = fixture(t, { legacy, frozen: false, quiet: false, config: { ai_translation_enabled: true },
        translate: async () => {
          if (unexpected) throw new Error(sensitive);
          return { ok: false, code: sensitive, message: sensitive,
            diagnostics: { elapsedMs: sensitive, requests: sensitive, cacheHit: sensitive, httpStatus: sensitive, retryAfterMs: sensitive } };
        } });
      await f.worker.tick();
      const [result] = diagnosticRecords(f.logs, 'ai_result');
      assert.equal(result.code, unexpected ? 'INTERNAL_ERROR' : 'UNKNOWN_RESULT');
      assert.doesNotMatch(f.logs.join('\n'), /synthetic-private-key|private\.invalid|echoed-body/);
      assert.equal(result.requests, undefined, 'unknown attempts must not be invented');
      assert.equal(f.sent.length > 0, !unexpected || legacy, 'preserve existing exception handling for each delivery path');
    });
  }
}

test('routed Telegram retries record attempt counts and safe outcomes without provider descriptions', async (t) => {
  let attempts = 0;
  const f = fixture(t, { quiet: false, send: async () => ++attempts < 3
    ? { ok: false, description: 'private-provider-body https://private.invalid token-secret' } : { ok: true } });
  await f.worker.tick();
  const records = diagnosticRecords(f.logs, 'telegram_attempt');
  assert.deepEqual(records.map(({ attempt, code, retryPlanned }) => ({ attempt, code, retryPlanned })), [
    { attempt: 1, code: 'REQUEST_FAILED', retryPlanned: true },
    { attempt: 2, code: 'REQUEST_FAILED', retryPlanned: true },
    { attempt: 3, code: 'SUCCESS', retryPlanned: false },
  ]);
  assert.ok(records.every((item) => item.source === 'alice' && item.tweetId === '2' && item.part === 1 && Number.isInteger(item.elapsedMs)));
  assert.equal(records[0].retryAfterMs, 2000);
  assert.doesNotMatch(f.logs.join('\n'), /private-provider-body|private\.invalid|token-secret/);
  assert.equal(f.pending().length, 0);
});

test('routed Telegram final failure and rate-limit backoff are explicit diagnostic outcomes', async (t) => {
  for (const response of [{ ok: false, permanent: true }, { ok: false, rateLimited: true, retryAfter: 60 }]) {
    await t.test(response.permanent ? 'permanent' : 'rate limited', async (t) => {
      const f = fixture(t, { quiet: false, send: async () => response });
      await f.worker.tick();
      const [record] = diagnosticRecords(f.logs, 'telegram_attempt');
      assert.equal(record.code, response.permanent ? 'PERMANENT_FAILURE' : 'RATE_LIMITED');
      assert.equal(record.retryPlanned, false); assert.equal(record.attempt, 1);
      if (response.rateLimited) assert.equal(record.retryAfterMs, 60000);
      assert.equal(f.pending().length, 1); assert.equal(f.plan().next, 0);
    });
  }
});

test('routed retry diagnostics reflect cancellation during the failed request', async (t) => {
  let f;
  f = fixture(t, { quiet: false, send: async () => {
    f.cfg.paused = true; f.worker.setPaused(true);
    return { ok: false };
  } });
  await f.worker.tick();
  const [record] = diagnosticRecords(f.logs, 'telegram_attempt');
  assert.equal(record.retryPlanned, false); assert.equal(record.cancelled, true);
  assert.equal(record.retryAfterMs, undefined); assert.equal(f.sent.length, 1);
  assert.equal(f.pending().length, 1); assert.equal(f.plan().next, 0);
});

test('digest diagnostics correlate the full batch and remain within the log-line budget', async (t) => {
  const f = fixture(t, { quiet: false, frozen: false,
    summarize: async (tweets) => {
      assert.equal(tweets.length, 50);
      return { ok: false, code: 'REQUEST_FAILED', diagnostics: { elapsedMs: 15000, requests: 1, cacheHit: false, httpStatus: 503 } };
    } });
  const ids = Array.from({ length: 49 }, (_, index) => String(10000000000000000000000000000000n + BigInt(index)));
  f.box.capture('alice', ids.map((id) => ({ id, text: 'Synthetic digest member' })), f.target.destination, null, ids.at(-1), { targets: [f.target] });
  Object.assign(f.cfg.automation.digest, { enabled: true, ai: true, max_items: 50, interval_minutes: 5 });
  f.setNow(BEFORE_QUIET + 10 * 60000);
  await f.worker.tick();
  const starts = diagnosticRecords(f.logs, 'ai_start'), results = diagnosticRecords(f.logs, 'ai_result');
  assert.equal(results.length, 1); assert.equal(starts[0].operationId, results[0].operationId);
  assert.equal(results[0].purpose, 'summary'); assert.deepEqual(results[0].tweetIds, ['2', ...ids]);
  assert.equal(results[0].decision, 'prepare_plain_digest'); assert.equal(results[0].httpStatus, 503);
  assert.equal(f.pending().length, 0);
  for (const record of [starts[0], results[0]]) {
    // The formatter defensively permits up to 100 identifiers, above the
    // current configured batch maximum (50), without hitting state.log's cap.
    const worstCase = { ...record, source: 'search:' + 'a'.repeat(24),
      tweetIds: Array(100).fill('9'.repeat(32)), retryAfterMs: 60000 };
    assert.ok(JSON.stringify(worstCase).length + 100 < 4096);
  }
  assert.doesNotMatch(f.logs.join('\n'), /Synthetic digest member|Original captured text/);
});

test('shared long digests fit the durable queue in separate batches and send every original once', async (t) => {
  const batches = [];
  const f = fixture(t, { accounts: ['alice', 'bob'], quiet: false, frozen: false,
    summarize: async (tweets) => { batches.push(tweets.map((item) => item.id)); return { ok: true, text: '中文摘要' }; } });
  const tweets = Array.from({ length: 49 }, (_, i) => ({ id: String(i + 3), text: '长'.repeat(600) }));
  f.box.capture('alice', tweets, f.target.destination, null, '51', { targets: [f.target] });
  f.box.capture('bob', [{ id: '2', text: 'Original captured text' }, ...tweets], f.target.destination, null, '51', { targets: [f.target] });
  Object.assign(f.cfg.automation.digest, { enabled: true, ai: true, max_items: 50, interval_minutes: 5 });
  f.setNow(BEFORE_QUIET + 10 * 60000);
  await f.worker.tick();
  assert.ok(batches.length > 1);
  const ids = Array.from({ length: 50 }, (_, i) => String(i + 2));
  assert.deepEqual(batches.flat(), ids);
  const allText = f.sent.map((part) => part.text).join('');
  assert.deepEqual([...allText.matchAll(/https:\/\/x\.com\/i\/status\/(\d+)/g)].map((match) => match[1]), ids);
  const records = f.files.get('delivery_state.json').accounts;
  assert.equal(records.alice.pending.length, 0);
  assert.equal(records.bob.pending.length, 0);
});

test('missing Bot freezes established checkpoints until first configuration', async (t) => {
  let fetches = 0;
  const f = fixture(t, { frozen: false, quiet: false, collect: async () => {
    fetches++;
    return { ok: true, tweets: [{ id: '3', text: 'New original' }], coverage: { complete: true, reachedSince: true, newestId: '3' } };
  } });
  f.secrets.tg_bot_token = '';
  await f.worker.tick();
  assert.equal(fetches, 0);
  assert.equal(f.sent.length, 0);
  assert.equal(f.files.get('delivery_state.json').accounts.alice.acquisitionWatermark, '2');
  f.secrets.tg_bot_token = 'synthetic-bot';
  f.worker.configChanged(2, { paused: false });
  await f.worker.tick();
  assert.equal(fetches, 1);
  assert.equal(f.files.get('delivery_state.json').accounts.alice.acquisitionWatermark, '3');
  assert.equal(f.pending().length, 0);
});

test('failing alert storage leaves successful collection and later due sources running', async (t) => {
  const sources = [];
  const f = fixture(t, { accounts: ['alice', 'bob'], quiet: false, observe() { throw new Error('unavailable'); },
    collect: async ({ username }) => { sources.push(username); return emptyPage(); } });
  f.cfg.automation.alerts.enabled = true;
  await f.worker.tick();
  assert.deepEqual(sources, ['alice','bob']);
  assert.equal(f.status.accounts.alice.ok, true);
  assert.equal(f.status.accounts.bob.ok, true);
  assert.equal(f.logs.filter((line) => line.includes('提醒状态不可用')).length, 1);
  assert.equal(f.pending().length, 0);
});
