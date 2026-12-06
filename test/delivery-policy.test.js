'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { resolveTargets, destination, isQuiet, quietEnd, deliverySchedule } = require('../lib/delivery-policy');
const { defaults } = require('../lib/automation-settings');
const date = (value) => Date.parse(value);

test('source targets override groups and aliases deduplicate the same chat/topic', () => {
  const cfg = { tg_chat_id: '9', automation: { targets: [
    { id: 'a', chat_id: '-100', thread_id: 1 }, { id: 'alias', chat_id: '-100', thread_id: 1 },
    { id: 'b', chat_id: '-100', thread_id: 2 },
  ], groups: [{ id: 'g', target_ids: ['a', 'b'] }] } };
  assert.deepEqual(resolveTargets({ group_id: 'g' }, cfg).map((entry) => entry.id), ['a', 'b']);
  assert.deepEqual(resolveTargets({ group_id: 'g', target_ids: ['b'] }, cfg).map((entry) => entry.id), ['b']);
  assert.deepEqual(resolveTargets({ target_ids: ['a', 'alias'] }, cfg).map((entry) => entry.id), ['a']);
  assert.equal(resolveTargets({}, cfg)[0].chat_id, '9');
  assert.deepEqual(resolveTargets({}, { tg_chat_id: '' }), []);
  assert.throws(() => resolveTargets({ group_id: 'missing' }, cfg));
  assert.throws(() => resolveTargets({ target_ids: ['missing'] }, cfg));
});

test('destination preserves the legacy chat ledger and isolates topics and bots', () => {
  const secrets = { tg_bot_token: 'synthetic' };
  const legacy = crypto.createHash('sha256').update(JSON.stringify(['synthetic', '-100'])).digest('hex');
  assert.equal(destination({ chat_id: '-100' }, secrets), legacy);
  assert.notEqual(destination({ chat_id: '-100', thread_id: 1 }, secrets), legacy);
  assert.notEqual(destination({ chat_id: '-100', thread_id: 1 }, secrets), destination({ chat_id: '-100', thread_id: 2 }, secrets));
  assert.notEqual(destination({ chat_id: '-100' }, secrets), destination({ chat_id: '-100' }, { tg_bot_token: 'other' }));
});

test('quiet hours span midnight in the configured timezone and urgent sources bypass them', () => {
  const automation = defaults();
  automation.quiet_hours.enabled = true;
  const now = date('2026-12-06T15:30:00Z'); // Shanghai 23:30
  assert.equal(isQuiet(automation.quiet_hours, now), true);
  assert.equal(isQuiet(automation.quiet_hours, date('2026-12-07T00:00:00Z')), false);
  const schedule = deliverySchedule({}, { automation }, now - 1000, now);
  assert.equal(schedule.due, false);
  assert.equal(schedule.reason, 'quiet-hours');
  assert.equal(schedule.nextAt, date('2026-12-07T00:00:00Z'));
  assert.equal(deliverySchedule({ delivery_mode: 'urgent' }, { automation }, now, now).due, true);
});

test('DST skipped and repeated hours release at the first actual nonquiet minute', () => {
  const quiet = { enabled: true, start: '01:00', end: '02:30', timezone: 'America/New_York' };
  assert.equal(quietEnd(quiet, date('2026-03-08T06:45:00Z')), date('2026-03-08T07:00:00Z'));
  assert.equal(quietEnd(quiet, date('2026-11-01T05:30:00Z')), date('2026-11-01T07:30:00Z'));
});

test('digest deadlines are stable across restart and fixed UTC interval boundaries', () => {
  const automation = defaults();
  const capturedAt = date('2026-12-06T12:12:00Z');
  const first = deliverySchedule({ delivery_mode: 'digest' }, { automation }, capturedAt, capturedAt);
  assert.equal(first.due, false);
  assert.equal(first.nextAt, date('2026-12-06T13:00:00Z'));
  assert.equal(first.bucket, first.nextAt);
  const afterRestart = deliverySchedule({ delivery_mode: 'digest' }, { automation }, capturedAt, date('2026-12-06T13:02:00Z'));
  assert.equal(afterRestart.due, true);
  assert.equal(afterRestart.bucket, first.bucket);
  assert.equal(deliverySchedule({}, {}, capturedAt, capturedAt).due, true);
  automation.digest.enabled = true;
  assert.equal(deliverySchedule({}, { automation }, capturedAt, capturedAt).digest, true);
  assert.equal(deliverySchedule({ delivery_mode: 'urgent' }, { automation }, capturedAt, capturedAt).digest, false);
});
