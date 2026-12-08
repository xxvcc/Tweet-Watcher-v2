'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createAlerts } = require('../lib/alerts');
const runtime = require('../lib/runtime');
const cfg = { tg_chat_id: '-100', automation: { alerts: { enabled: true, failure_threshold: 2, cooldown_minutes: 5 } } };
const secret = { tg_bot_token: 'synthetic-bot-token' };
function fixture(t) {
  let saved, fail = false;
  t.mock.method(runtime, 'blocked', () => null);
  const store = { readState: () => saved ? { status: 'ok', value: structuredClone(saved) } : { status: 'missing' },
    writeJSON: (_file, value) => { if (fail) throw new Error('synthetic failure'); saved = structuredClone(value); } };
  return { alerts: createAlerts(store), store, fail: (value = true) => { fail = value; }, state: () => saved, remove: () => { saved = undefined; } };
}
const failed = { active: true, kind: 'collection', message: 'never forward synthetic-password raw diagnostic' };
test('alerts require consecutive failures and send recovery with a persistent cooldown', async (t) => {
  const { alerts, store, state } = fixture(t);
  alerts.observe('alice', failed, cfg, 1000);
  assert.equal(alerts.list().items.length, 0);
  alerts.observe('alice', failed, cfg, 2000);
  assert.equal(alerts.list().items[0].type, 'failure');
  const sent = [];
  await alerts.dispatch(cfg, secret, async (value) => { sent.push(value); return { ok: true }; }, () => true, 2000);
  const restarted = createAlerts(store);
  restarted.observe('alice', failed, cfg, 3000);
  assert.equal(restarted.list().items.length, 1);
  restarted.observe('alice', failed, cfg, 302000);
  assert.equal(restarted.list().items[0].type, 'reminder');
  await restarted.dispatch(cfg, secret, async (value) => { sent.push(value); return { ok: true }; }, () => true, 302000);
  restarted.observe('alice', { active: false, kind: 'collection' }, cfg, 303000);
  assert.equal(restarted.list().items[0].type, 'recovery');
  await restarted.dispatch(cfg, secret, async (value) => { sent.push(value); return { ok: true }; }, () => true, 303000);
  assert.equal(sent.length, 3);
  assert.doesNotMatch(JSON.stringify(state()), /synthetic-password|raw diagnostic|synthetic-bot-token/);
  assert.doesNotMatch(JSON.stringify(restarted.list()), /binding|chat_id|synthetic-password/);
});
test('unattempted alerts coalesce on recovery and reset the failure threshold', (t) => {
  const { alerts } = fixture(t);
  alerts.observe('alice', failed, cfg, 1000);
  alerts.observe('alice', failed, cfg, 2000);
  alerts.observe('alice', { active: false, kind: 'collection' }, cfg, 3000);
  assert.equal(alerts.list().items.length, 0);
  alerts.observe('alice', failed, cfg, 4000);
  assert.equal(alerts.list().items.length, 0);
  alerts.observe('alice', failed, cfg, 5000);
  assert.equal(alerts.list().items[0].type, 'failure');
});
test('alerts obey runtime/pause/cancellation and persist before any external send', async (t) => {
  const { alerts, fail } = fixture(t);
  alerts.observe('alice', failed, cfg, 1000);
  alerts.observe('alice', failed, cfg, 2000);
  let calls = 0;
  const send = async () => { calls++; return { ok: true }; };
  await alerts.dispatch({ ...cfg, paused: true }, secret, send, () => true, 2000);
  await alerts.dispatch(cfg, secret, send, () => false, 2000);
  runtime.blocked.mock.mockImplementation(() => ({ disabled: true }));
  await alerts.dispatch(cfg, secret, send, () => true, 2000);
  assert.equal(calls, 0);
  runtime.blocked.mock.mockImplementation(() => null);
  fail();
  await assert.rejects(alerts.dispatch(cfg, secret, send, () => true, 2000));
  assert.equal(calls, 0);
});
test('retry preserves the original destination/topic and prevents credential retargeting', async (t) => {
  const { alerts } = fixture(t);
  const routed = { ...cfg, automation: { ...cfg.automation, targets: [{ id: 'ops', chat_id: '-200', thread_id: 42 }],
    alerts: { ...cfg.automation.alerts, target_id: 'ops' } } };
  alerts.observe('alice', failed, routed, 1000);
  alerts.observe('alice', failed, routed, 2000);
  const attempts = [];
  const send = async (value) => { attempts.push(value); return { ok: false, retryAfter: 120 }; };
  await alerts.dispatch(cfg, secret, send, () => true, 2000);
  await alerts.dispatch(cfg, secret, send, () => true, 3000);
  assert.equal(attempts.length, 1);
  assert.equal(attempts[0].chatId, '-200');
  assert.equal(attempts[0].threadId, 42);
  assert.equal((await alerts.dispatch(cfg, { tg_bot_token: 'changed' }, send, () => true, 122000)).blocked, true);
  assert.equal(attempts.length, 1);
});
test('observations during a notification request survive acknowledgement', async (t) => {
  const { alerts } = fixture(t);
  alerts.observe('alice', failed, cfg, 1000);
  alerts.observe('alice', failed, cfg, 2000);
  await alerts.dispatch(cfg, secret, async () => {
    alerts.observe('alice', { active: false, kind: 'collection' }, cfg, 3000);
    return { ok: true };
  }, () => true, 2000);
  const list = alerts.list();
  assert.equal(list.items.length, 2);
  assert.equal(list.items[0].type, 'recovery');
  assert.equal(list.items[1].status, 'sent');
  assert.equal(list.conditions[0].active, false);
});
test('a previously observed alert ledger cannot disappear silently within a process', async (t) => {
  const { alerts, remove } = fixture(t);
  alerts.observe('alice', failed, cfg, 1000);
  remove();
  assert.throws(() => alerts.list(), { code: 'ALERT_STATE' });
  assert.throws(() => alerts.observe('alice', failed, cfg, 2000), { code: 'ALERT_STATE' });
  await assert.rejects(alerts.dispatch(cfg, secret, async () => { throw new Error('must not send'); }), { code: 'ALERT_STATE' });
});
test('explicit dismissal retains history and lets a current incident use the new bot and target', async (t) => {
  const { alerts } = fixture(t);
  alerts.observe('alice', failed, cfg, 1000);
  alerts.observe('alice', failed, cfg, 2000);
  await alerts.dispatch(cfg, secret, async () => ({ ok: false }), () => true, 2000);
  const id = alerts.list().items[0].id;
  assert.deepEqual(alerts.dismiss(id, 3000), { ok: true });
  assert.equal(alerts.list().items[0].status, 'dismissed');
  assert.equal(alerts.dismiss(id, 3000).code, 'ALERT_NOT_PENDING');
  const changed = { ...cfg, tg_chat_id: '-300' };
  alerts.observe('alice', failed, changed, 4000);
  const requests = [];
  await alerts.dispatch(changed, { tg_bot_token: 'new-synthetic-token' }, async (request) => { requests.push(request); return { ok: true }; }, () => true, 4000);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].chatId, '-300');
  assert.equal(requests[0].botToken, 'new-synthetic-token');
  assert.equal(alerts.list().items.length, 2);
  assert.equal(alerts.list().items[1].status, 'dismissed');
});
test('dismissal rejects an in-flight notification and never cancels its successful acknowledgement', async (t) => {
  const { alerts } = fixture(t);
  alerts.observe('alice', failed, cfg, 1000);
  alerts.observe('alice', failed, cfg, 2000);
  const id = alerts.list().items[0].id;
  await alerts.dispatch(cfg, secret, async () => {
    assert.equal(alerts.dismiss(id, 2000).code, 'ALERT_BUSY');
    return { ok: true };
  }, () => true, 2000);
  assert.equal(alerts.list().items[0].status, 'sent');
  assert.equal(alerts.dismiss(id, 3000).code, 'ALERT_NOT_PENDING');
});
test('recovery cannot overtake its failed incident during backoff while unrelated alerts progress', async (t) => {
  const { alerts } = fixture(t);
  alerts.observe('alice', failed, cfg, 1000);
  alerts.observe('alice', failed, cfg, 2000);
  await alerts.dispatch(cfg, secret, async () => ({ ok: false }), () => true, 2000);
  alerts.observe('alice', { active: false, kind: 'collection' }, cfg, 3000);
  alerts.observe('bob', failed, cfg, 3000);
  alerts.observe('bob', failed, cfg, 4000);
  const sent = [];
  const send = async (request) => { sent.push(request.text); return { ok: true }; };
  assert.equal((await alerts.dispatch(cfg, secret, send, () => true, 4000)).sent, 1);
  assert.match(sent[0], /异常提醒.*bob/);
  assert.equal((await alerts.dispatch(cfg, secret, send, () => true, 5000)).sent, 0);
  await alerts.dispatch(cfg, secret, send, () => true, 62000);
  await alerts.dispatch(cfg, secret, send, () => true, 62001);
  assert.match(sent[1], /异常提醒.*alice/);
  assert.match(sent[2], /已恢复.*alice/);
});

test('healthy backlog sweeps perform no writes and legacy ages survive restart in one batch', (t) => {
  const { alerts, store } = fixture(t);
  const write = t.mock.method(store, 'writeJSON');
  const settings = { ...cfg, automation: { alerts: { ...cfg.automation.alerts, backlog_minutes: 1, failure_threshold: 1 } } };
  const empty = [['alice', []], ['bob', []]];
  for (const now of [1000, 6000, 11000]) alerts.observeBacklogs(empty, settings, now);
  assert.equal(write.mock.callCount(), 0);
  const pending = [['alice', [{ id: '2' }, { id: '3' }]], ['bob', [{ id: '7' }]]];
  alerts.observeBacklogs(pending, settings, 50000);
  alerts.observeBacklogs(pending, settings, 55000);
  assert.equal(write.mock.callCount(), 1);
  const restarted = createAlerts(store);
  pending[0][1].shift();
  restarted.observeBacklogs(pending, settings, 110001);
  assert.deepEqual(restarted.list().items.map((item) => item.key).sort(), ['backlog:alice', 'backlog:bob']);
  assert.equal(write.mock.callCount(), 2);
  restarted.observeBacklogs(empty, settings, 115000);
  restarted.observeBacklogs(empty, settings, 120000);
  assert.equal(write.mock.callCount(), 3);
  assert.equal(restarted.list().items.length, 0);
});
