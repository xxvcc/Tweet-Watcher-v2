'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createOutbox, MAX_BYTES, MAX_DELIVERED, DISCOVERY_RETENTION_MS } = require('../lib/outbox');
const A = 'a'.repeat(64), B = 'b'.repeat(64);
const targets = [{ destination: A, chat_id: '-1' }, { destination: B, chat_id: '-2' }];
const tweet = (id, text = 'synthetic') => ({ id: String(id), text, time: '', url: '', name: '', is_rt: false });
function fixture(initial = []) {
  const files = new Map([...initial].map(([name, value]) => [name, structuredClone(value)]));
  const store = { readState: (name) => files.has(name) ? { status: 'ok', value: structuredClone(files.get(name)) } : { status: 'missing' },
    writeJSON: (name, value) => files.set(name, structuredClone(value)) };
  const box = createOutbox(store, 200);
  box.configureHistory({ history_days: 30, history_limit: 1000 });
  return { box, files, store, bytes: () => Buffer.byteLength(JSON.stringify(files.get('delivery_state.json'), null, 2)) };
}

test('acquisition during a prepared route cannot consume the space needed for the tenth part acknowledgement', () => {
  const { box, files, store, bytes } = fixture();
  box.baseline('alice', ['1'], '1');
  box.capture('alice', [tweet(2)], A, null, '2', { targets });
  box.prepareRoutes('alice', ['2'], A, Array.from({ length: 10 }, () => ({ kind: 'text', text: 'part' })));
  for (let part = 0; part < 9; part++) box.acknowledgeRoutePart('alice', '2', A, part);

  const admissionLimit = MAX_BYTES - 65536;
  let id = 3;
  while (admissionLimit - bytes() > 110000) {
    box.capture('alice', [tweet(id, 'x'.repeat(100000))], A, null, String(id), { targets });
    id++;
  }
  // Determine serialization overhead with a separate synthetic store, then
  // admit exactly to the capture limit while a network request could be pending.
  const trial = fixture(files);
  trial.box.capture('alice', [tweet(id, '')], A, null, String(id), { targets });
  const remainder = admissionLimit - trial.bytes();
  assert.ok(remainder >= 0 && remainder <= 100000);
  box.capture('alice', [tweet(id, 'x'.repeat(remainder))], A, null, String(id), { targets });
  assert.equal(bytes(), admissionLimit);
  const checkpoint = box.get('alice').acquisitionWatermark;
  assert.throws(() => box.capture('alice', [tweet(id + 1, 'one more')], A, null, String(id + 1), { targets }), { code: 'OUTBOX_FULL' });
  assert.equal(box.get('alice').acquisitionWatermark, checkpoint);
  // A newly added source may finish its first collection while this route is
  // awaiting Telegram. Baseline IDs cannot consume confirmation headroom either.
  const newSourceIds = Array.from({ length: 200 }, (_, index) => String(10n ** 31n + BigInt(index)));
  assert.throws(() => box.baseline('new_source', newSourceIds, newSourceIds.at(-1)), { code: 'OUTBOX_FULL' });
  assert.equal(box.get('new_source'), null);
  assert.equal(box.get('alice').acquisitionWatermark, checkpoint);
  assert.equal(box.ready(), true);

  // Diagnostic metadata is also non-progress: a failure on another target
  // cannot consume the confirmation space of the already-started request.
  assert.throws(() => box.routeError('alice', '2', B, 'temporary failure'), { code: 'OUTBOX_FULL' });
  assert.equal(box.get('alice').pending[0].routes[1].error, undefined);

  // Telegram has accepted part nine: increasing next from 9 to 10 must commit.
  box.acknowledgeRoutePart('alice', '2', A, 9);
  assert.equal(box.get('alice').pending[0].routes[0].delivery.next, 10);
  const restarted = createOutbox(store, 200);
  assert.equal(restarted.get('alice').pending[0].routes[0].delivery.next, 10);
  restarted.completeRoute('alice', '2', A);
  assert.equal(restarted.get('alice').pending[0].routes[0].done, true);
  assert.equal(restarted.get('alice').pending[0].routes[1].done, false);
});

test('legacy global delivery does not modify the same tweet queued to a different routed destination', () => {
  const { box, files } = fixture();
  box.baseline('alice', ['1'], '1');
  box.baseline('bob', ['1'], '1');
  box.capture('alice', [tweet(2)], A, null, '2');
  // The record-level binding still uses the global destination; actual routes
  // deliberately differ. Legacy sharing must inspect the tweet's route format.
  box.capture('bob', [tweet(2)], A, null, '2', { targets: [targets[1]] });
  const before = structuredClone(box.get('bob').pending[0]);
  box.prepareDelivery('alice', '2', [{ kind: 'text', text: 'legacy text' }]);
  assert.deepEqual(box.get('bob').pending[0], before);
  box.acknowledgePart('alice', '2', 0);
  assert.deepEqual(box.get('bob').pending[0], before);
  box.acknowledge('alice', '2', []);
  assert.equal(box.get('alice').pending.length, 0);
  assert.deepEqual(box.get('bob').pending[0], before);
  assert.equal(files.get('delivery_state.json').delivered.some((item) => item.destination === B && item.id === '2'), false);
  box.prepareRoutes('bob', ['2'], B, [{ kind: 'text', text: 'routed text' }]);
  box.acknowledgeRoutePart('bob', '2', B, 0);
  box.completeRoute('bob', '2', B);
  assert.equal(box.get('bob').pending.length, 0);
  assert.deepEqual(new Set(files.get('delivery_state.json').delivered.map((item) => item.destination)), new Set([A, B]));
});

test('routed admission cannot consume the last confirmation slot reserved by a prepared legacy message', (t) => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const initial = fixture();
  for (const source of ['alice', 'bob']) initial.box.baseline(source, ['20000'], '20000');
  initial.files.get('delivery_state.json').delivered = Array.from({ length: MAX_DELIVERED - 1 }, (_, i) =>
    ({ id: String(i + 2), destination: A, at: now }));
  const { box, files, store } = fixture(initial.files);
  box.capture('alice', [tweet('20001')], A, null, '20001');
  const parts = [{ kind: 'text', text: 'legacy message may already be in flight' }];

  // Unprepared legacy messages retain their previous admission semantics. If
  // a routed item takes the last slot first, preparing the legacy item stops.
  const unprepared = fixture(files);
  unprepared.box.capture('bob', [tweet('20002')], A, null, '20002', { targets: [targets[0]] });
  assert.equal(unprepared.box.get('bob').pending[0].id, '20002');
  assert.throws(() => unprepared.box.prepareDelivery('alice', '20001', parts), { code: 'OUTBOX_FULL' });
  assert.equal(unprepared.box.get('alice').pending[0].delivery, undefined);

  box.prepareDelivery('alice', '20001', parts);
  const before = structuredClone(files.get('delivery_state.json'));
  assert.throws(() => box.capture('bob', [tweet('20002')], A, null, '20002', { targets: [targets[0]] }), { code: 'OUTBOX_FULL' });
  assert.equal(box.ready(), true);
  assert.equal(box.get('bob').acquisitionWatermark, '20000');
  assert.equal(box.get('bob').pending.length, 0);
  assert.deepEqual(files.get('delivery_state.json'), before);

  box.acknowledgePart('alice', '20001', 0);
  const restarted = createOutbox(store, 200);
  restarted.flush();
  assert.equal(restarted.get('alice').pending[0].delivery.next, 1);
  restarted.acknowledge('alice', '20001', []);
  assert.equal(restarted.get('alice').pending.length, 0);
  assert.equal(files.get('delivery_state.json').delivered.length, MAX_DELIVERED);
  assert.equal(files.get('delivery_state.json').delivered.at(-1).id, '20001');

  // Confirmation consumes the reservation; it is only reclaimed once the
  // retention policy allows it, together with the next capture transaction.
  now += DISCOVERY_RETENTION_MS + 1;
  restarted.capture('bob', [tweet('20002')], A, null, '20002', { targets: [targets[0]] });
  assert.equal(restarted.get('bob').acquisitionWatermark, '20002');
  assert.equal(files.get('delivery_state.json').delivered.length, 0);
  restarted.prepareRoutes('bob', ['20002'], A, [{ kind: 'text', text: 'new routed message' }]);
  restarted.acknowledgeRoutePart('bob', '20002', A, 0);
  restarted.completeRoute('bob', '20002', A);
  assert.equal(restarted.get('bob').pending.length, 0);
  assert.deepEqual(files.get('delivery_state.json').delivered.map((item) => item.id), ['20002']);
});

const searchSource = 'search:' + 'c'.repeat(24);
test('digest capacity preflight admits the exact serialized boundary including all cross-source copies', () => {
  const first = fixture();
  for (const source of ['alice', 'bob', 'filler']) first.box.baseline(source, ['1'], '1');
  const options = { targets: [targets[0]] };
  const ids = ['2', '3'];
  for (const source of ['alice', 'bob']) first.box.capture(source, ids.map((id) => tweet(id)), A, null, '3', options);
  first.box.capture('filler', Array.from({ length: 64 }, (_, i) => tweet(10 + i, '')), B, null, '73', { targets: [targets[1]] });
  const parts = [{ kind: 'text', text: '内容\n含引号 " 与分段' }, { kind: 'text', text: '第二段' }];
  const sample = fixture(first.files);
  sample.box.prepareRoutes('alice', ids, A, parts);
  const limit = MAX_BYTES - 65536;
  let padding = limit - sample.bytes();
  const fillers = first.files.get('delivery_state.json').accounts.filler.pending;
  for (const entry of fillers) {
    const amount = Math.min(100000, padding);
    entry.text = 'x'.repeat(amount);
    padding -= amount;
  }
  assert.equal(padding, 0);
  const exact = fixture(first.files);
  assert.equal(exact.box.fitsDigest(ids, A, parts), true);
  exact.box.prepareRoutes('alice', ids, A, parts);
  assert.equal(exact.bytes(), limit);
  fillers.at(-1).text += 'x';
  const over = fixture(first.files);
  assert.equal(over.box.fitsDigest(ids, A, parts), false);
  assert.throws(() => over.box.prepareRoutes('alice', ids, A, parts), { code: 'OUTBOX_FULL' });
});

function fullLedger({ expired = true, search = false } = {}) {
  const initial = fixture();
  initial.box.baseline('alice', ['20001'], '20001');
  if (search) initial.box.baseline(searchSource, ['1'], '1');
  const snapshot = initial.files.get('delivery_state.json');
  const at = Date.now() - (expired ? DISCOVERY_RETENTION_MS + 1000 : 0);
  snapshot.delivered = Array.from({ length: MAX_DELIVERED }, (_, i) => ({ id: String(i + 2), destination: A, at }));
  // The reader must accept the exact full state before admission is attempted.
  const restarted = fixture(initial.files);
  restarted.box.flush();
  assert.equal(restarted.box.get('alice').pending.length, 0);
  return restarted;
}

test('capture reclaims an expired full ledger without requiring an existing pending plan', () => {
  const { box, files, store } = fullLedger();
  box.capture('alice', [tweet('20002')], A, null, '20002', { targets: [targets[0]] });
  assert.equal(files.get('delivery_state.json').delivered.length, 0);
  const restarted = createOutbox(store, 200);
  restarted.flush();
  assert.equal(restarted.get('alice').acquisitionWatermark, '20002');
  assert.equal(restarted.get('alice').pending[0].id, '20002');
  restarted.prepareRoutes('alice', ['20002'], A, [{ kind: 'text', text: 'captured after expiry' }]);
  restarted.acknowledgeRoutePart('alice', '20002', A, 0);
  restarted.completeRoute('alice', '20002', A);
  assert.equal(restarted.get('alice').pending.length, 0);
  assert.deepEqual(files.get('delivery_state.json').delivered.map((item) => item.id), ['20002']);
});

for (const protection of ['retention', 'search-window']) {
  test(`capture preserves a full ledger protected by ${protection} and leaves the checkpoint unchanged`, () => {
    const { box, files } = fullLedger({ expired: protection !== 'retention', search: protection === 'search-window' });
    const before = structuredClone(files.get('delivery_state.json'));
    assert.throws(() => box.capture('alice', [tweet('20002')], A, null, '20002', { targets: [targets[0]] }), { code: 'OUTBOX_FULL' });
    assert.equal(box.ready(), true, 'capacity refusal must not leave an uncommitted transaction');
    assert.equal(box.get('alice').acquisitionWatermark, '20001');
    assert.equal(box.get('alice').pending.length, 0);
    assert.deepEqual(files.get('delivery_state.json'), before);
  });
}

test('advancing a search checkpoint can release an expired full ledger in the same capture transaction', () => {
  const { box, files } = fullLedger({ search: true });
  const advancedId = String((86400000n << 22n) + 20001n);
  box.capture(searchSource, [tweet(advancedId)], A, null, advancedId, { targets: [targets[0]] });
  assert.equal(box.get(searchSource).acquisitionWatermark, advancedId);
  assert.equal(box.get(searchSource).pending[0].id, advancedId);
  assert.equal(files.get('delivery_state.json').delivered.length, 0);
});

test('capture retains expired confirmations referenced by newly captured and existing incomplete multi-target messages', () => {
  const initial = fixture();
  for (const source of ['alice', 'bob']) initial.box.baseline(source, ['1'], '1');
  initial.box.capture('alice', [tweet('2')], A, null, '2', { targets: [targets[0]] });
  initial.box.prepareRoutes('alice', ['2'], A, [{ kind: 'text', text: 'first target' }]);
  initial.box.acknowledgeRoutePart('alice', '2', A, 0);
  initial.box.completeRoute('alice', '2', A);
  initial.files.get('delivery_state.json').delivered[0].at = Date.now() - DISCOVERY_RETENTION_MS - 1000;
  const { box, files, store } = fixture(initial.files);

  box.capture('bob', [tweet('2')], A, null, '2', { targets });
  assert.equal(box.get('bob').pending[0].routes[0].done, true, 'the already delivered target must not replay');
  assert.equal(box.get('bob').pending[0].routes[1].done, false);
  box.capture('alice', [tweet('3')], A, null, '3', { targets: [targets[0]] });
  assert.deepEqual(files.get('delivery_state.json').delivered.map((item) => item.id), ['2']);
  const restarted = createOutbox(store, 200);
  restarted.flush();
  assert.equal(restarted.get('bob').pending[0].routes[0].done, true);
  restarted.prepareRoutes('bob', ['2'], B, [{ kind: 'text', text: 'second target' }]);
  restarted.acknowledgeRoutePart('bob', '2', B, 0);
  restarted.completeRoute('bob', '2', B);
  restarted.capture('alice', [tweet('4')], A, null, '4', { targets: [targets[0]] });
  assert.equal(files.get('delivery_state.json').delivered.some((item) => item.id === '2' && item.destination === A), false);
  assert.equal(files.get('delivery_state.json').delivered.some((item) => item.id === '2' && item.destination === B), true);
});

for (const visible of [false, true]) {
  test(`capture commits ledger expiry and the new message atomically after a ${visible ? 'visible' : 'pre-write'} failure`, () => {
    const { box, files, store } = fullLedger();
    const write = store.writeJSON;
    store.writeJSON = (name, value) => {
      if (visible) write(name, value);
      throw new Error('synthetic persistence failure');
    };
    assert.throws(() => box.capture('alice', [tweet('20002')], A, null, '20002', { targets: [targets[0]] }), { code: 'OUTBOX_WRITE' });
    assert.equal(box.ready(), false);
    assert.equal(box.get('alice').acquisitionWatermark, '20001');
    assert.equal(box.get('alice').pending.length, 0);
    assert.equal(files.get('delivery_state.json').delivered.length, visible ? 0 : MAX_DELIVERED);
    assert.throws(() => box.prune(new Set()), /未落盘/);
    store.writeJSON = write;
    box.flush();
    const restarted = createOutbox(store, 200);
    restarted.flush();
    assert.equal(restarted.get('alice').acquisitionWatermark, '20002');
    assert.equal(restarted.get('alice').pending[0].id, '20002');
    assert.equal(files.get('delivery_state.json').delivered.length, 0);
  });
}

test('a quiet search protects only its subscribed destinations when releasing expired slots', () => {
  const { box, files } = fullLedger({ search: true });
  box.configureSearchDestinations(new Map([[searchSource, [A]]]), '20001');
  assert.throws(() => box.capture('alice', [tweet('20002')], B, null, '20002', { targets: [targets[1]] }), { code: 'OUTBOX_FULL' });
  assert.equal(box.get('alice').acquisitionWatermark, '20001');
  box.configureSearchDestinations(new Map([[searchSource, [B]]]), '20001');
  box.capture('alice', [tweet('20002')], B, null, '20002', { targets: [targets[1]] });
  assert.equal(files.get('delivery_state.json').delivered.length, 0);
  assert.equal(box.get('alice').pending[0].routes[0].destination, B);
});

test('re-subscribing a search target after its receipts expired does not replay late posts across restart', () => {
  const { box, store, files } = fixture();
  box.baseline('alice', ['1'], '1'); box.baseline(searchSource, ['1'], '1');
  const setRoutes = (outbox, targets, floor) => outbox.configureSearchDestinations(new Map([[searchSource, targets]]), floor);
  setRoutes(box, [A,B], '8');
  box.capture('alice', [tweet('9')], A, null, '9', { targets: [targets[0]] });
  box.prepareRoutes('alice', ['9'], A, [{ kind: 'text', text: 'original' }]);
  box.acknowledgeRoutePart('alice', '9', A, 0); box.completeRoute('alice', '9', A);
  files.get('delivery_state.json').delivered[0].at = Date.now() - DISCOVERY_RETENTION_MS - 5;
  const restart = () => { const outbox = createOutbox(store, 200); outbox.flush(); return outbox; };
  const switched = restart();
  setRoutes(switched, [B], '10');
  switched.capture('alice', [tweet('11')], A, null, '11', { targets: [targets[0]] });
  assert.equal(files.get('delivery_state.json').delivered.length, 0);
  setRoutes(switched, [A,B], '20');
  const rejoined = restart();
  setRoutes(rejoined, [A,B], '25');
  rejoined.capture(searchSource, [tweet('9'),tweet('21')], A, null, '21', { targets });
  const pending = rejoined.get(searchSource).pending;
  assert.deepEqual(pending.map((item) => item.routes.map((route) => route.destination)), [[B],[A,B]]);
});
