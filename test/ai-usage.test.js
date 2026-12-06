'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createUsage } = require('../lib/ai-usage');
function fixture() {
  let saved, failed = false;
  const store = { readState: () => saved === undefined ? { status: 'missing' } : { status: 'ok', value: structuredClone(saved) },
    writeJSON: (_name, value) => { if (failed) throw new Error('synthetic disk failure'); saved = structuredClone(value); } };
  return { store, usage: createUsage(store), fail: () => { failed = true; }, state: () => saved, remove: () => { saved = undefined; } };
}
const cfg = { automation: { ai: { input_price_per_million: 2, output_price_per_million: 8, currency: 'USD' } } };
test('usage retains actual tokens, frozen prices and restart-safe unfinished requests', () => {
  const { usage, store, state } = fixture();
  const id = usage.begin('translation', cfg, 1000);
  assert.equal(createUsage(store).getUsage().pending, 1);
  usage.finish(id, { ok: true, usage: { prompt_tokens: 1000, completion_tokens: 500 } });
  const report = createUsage(store).getUsage();
  assert.equal(report.totals.requests, 1);
  assert.equal(report.totals.success, 1);
  assert.equal(report.totals.knownUsage, 1);
  assert.equal(report.totals.costs.USD, 0.006);
  assert.equal(report.pending, 0);
  usage.finish(id, { ok: true, usage: { prompt_tokens: 1000, completion_tokens: 500 } });
  assert.deepEqual(usage.getUsage(), report);
  assert.doesNotMatch(JSON.stringify(state()), /prompt|api_key|endpoint|model/);
});
test('missing or malformed usage stays unknown, unpriced usage never invents cost', () => {
  const { usage } = fixture();
  for (const value of [undefined, {}, { prompt_tokens: 1.5, completion_tokens: 1 }, { prompt_tokens: -1, completion_tokens: 1 }]) {
    const id = usage.begin('summary', cfg, 1000);
    usage.finish(id, { ok: true, usage: value });
  }
  const id = usage.begin('test', {}, 1000);
  usage.finish(id, { ok: false, usage: { prompt_tokens: 10, completion_tokens: 20 } });
  const totals = usage.getUsage().totals;
  assert.equal(totals.requests, 5);
  assert.equal(totals.success, 4);
  assert.equal(totals.error, 1);
  assert.equal(totals.unknownUsage, 4);
  assert.equal(totals.knownUsage, 1);
  assert.equal(totals.unpricedUsage, 1);
  assert.deepEqual(totals.costs, {});
});
test('daily retention is bounded while lifetime totals and unknown interrupted attempts remain', () => {
  const { usage } = fixture();
  usage.begin('translation', cfg, 0);
  for (let day = 1; day <= 95; day++) {
    const id = usage.begin('translation', cfg, day * 86400000);
    usage.finish(id, { ok: true });
  }
  const report = usage.getUsage();
  assert.equal(report.days.length, 90);
  assert.equal(report.totals.requests, 96);
  assert.equal(report.totals.unknownUsage, 96);
  assert.equal(report.totals.error, 1);
  assert.equal(report.pending, 0);
});
test('corrupt accounting or persistence failure cannot become a new empty ledger', () => {
  const { usage, fail } = fixture();
  fail();
  assert.throws(() => usage.begin('translation', cfg), { code: 'USAGE_UNAVAILABLE' });
  const bad = createUsage({ readState: () => ({ status: 'ok', value: { version: 99 } }), writeJSON() { throw new Error('must not write'); } });
  assert.throws(() => bad.getUsage(), { code: 'USAGE_UNAVAILABLE' });
  assert.throws(() => bad.begin('summary', cfg), { code: 'USAGE_UNAVAILABLE' });
});
test('a previously observed usage ledger cannot disappear silently within a process', () => {
  const { usage, remove } = fixture();
  usage.begin('test', cfg, 1000);
  remove();
  assert.throws(() => usage.getUsage(), { code: 'USAGE_UNAVAILABLE' });
  assert.throws(() => usage.begin('test', cfg, 2000), { code: 'USAGE_UNAVAILABLE' });
});
