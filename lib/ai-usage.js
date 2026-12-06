'use strict';

// Counts describe this installation's observed requests, not a provider invoice.
// Pending requests survive crashes; missing usage is never treated as zero tokens.
const { randomUUID } = require('node:crypto');
const FILE = 'ai_usage.json';
const RETENTION_DAYS = 90;
const MAX_PENDING = 64;
const PURPOSES = ['translation', 'summary', 'test'];
const COUNTERS = ['requests', 'success', 'error', 'knownUsage', 'unknownUsage', 'unpricedUsage', 'inputTokens', 'outputTokens'];
const object = (v) => v && typeof v === 'object' && !Array.isArray(v);
const integer = (v) => Number.isSafeInteger(v) && v >= 0;
const price = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100000;
const empty = () => ({ ...Object.fromEntries(COUNTERS.map((key) => [key, 0])), costs: {} });
const unavailable = () => Object.assign(new Error('AI 用量记录不可用；未发起新的 AI 请求'), { code: 'USAGE_UNAVAILABLE' });
function validCounters(value) {
  return object(value) && COUNTERS.every((key) => integer(value[key])) && object(value.costs)
    && Object.entries(value.costs).every(([currency, amount]) => /^[A-Z]{3}$/.test(currency)
      && typeof amount === 'number' && Number.isFinite(amount) && amount >= 0);
}
function validate(doc) {
  if (!object(doc) || doc.version !== 1 || !validCounters(doc.totals) || !object(doc.days)
      || Object.keys(doc.days).length > RETENTION_DAYS || !Array.isArray(doc.pending) || doc.pending.length > MAX_PENDING) throw unavailable();
  for (const [day, value] of Object.entries(doc.days)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !validCounters(value)) throw unavailable();
  }
  const ids = new Set();
  for (const item of doc.pending) {
    if (!object(item) || typeof item.id !== 'string' || !/^[a-f0-9-]{36}$/.test(item.id) || ids.has(item.id)
      || !PURPOSES.includes(item.purpose) || !integer(item.startedAt) || !/^\d{4}-\d{2}-\d{2}$/.test(item.day)
      || !/^[A-Z]{3}$/.test(item.currency) || !price(item.inputPrice) || !price(item.outputPrice)) throw unavailable();
    ids.add(item.id);
  }
}
function validUsage(value) {
  return object(value) && integer(value.prompt_tokens) && integer(value.completion_tokens)
    && value.prompt_tokens <= 100000000 && value.completion_tokens <= 100000000
    && (value.total_tokens === undefined || value.total_tokens === value.prompt_tokens + value.completion_tokens);
}
function createUsage(store) {
  let persisted = false;
  function read() {
    const saved = store.readState(FILE);
    if (saved.status === 'missing' && !persisted) return { version: 1, totals: empty(), days: {}, pending: [] };
    if (saved.status !== 'ok') throw unavailable();
    validate(saved.value);
    persisted = true;
    return structuredClone(saved.value);
  }
  function save(doc) {
    const days = Object.keys(doc.days).sort().slice(-RETENTION_DAYS);
    doc.days = Object.fromEntries(days.map((day) => [day, doc.days[day]]));
    validate(doc);
    store.writeJSON(FILE, doc);
    persisted = true;
  }
  function count(doc, day, values, cost) {
    const rows = [doc.totals];
    // Old pending requests may complete after their daily row has expired.
    if (doc.days[day]) rows.push(doc.days[day]);
    for (const row of rows) {
      for (const [key, value] of Object.entries(values)) row[key] += value;
      if (cost) row.costs[cost.currency] = (row.costs[cost.currency] || 0) + cost.amount;
    }
  }
  return {
    begin(purpose, cfg = {}, now = Date.now()) {
      if (!PURPOSES.includes(purpose) || !integer(now)) throw unavailable();
      const doc = read();
      // No request can outlive the 15 second transport deadline in-process.
      // Older unfinished entries therefore represent an interrupted observation.
      for (const item of doc.pending.filter((item) => now - item.startedAt > 3600000)) {
        count(doc, item.day, { error: 1, unknownUsage: 1 });
      }
      doc.pending = doc.pending.filter((item) => now - item.startedAt <= 3600000);
      if (doc.pending.length >= MAX_PENDING) throw unavailable();
      const ai = cfg.automation?.ai || {};
      const day = new Date(now).toISOString().slice(0, 10);
      const entry = { id: randomUUID(), purpose, day, startedAt: now,
        currency: /^[A-Z]{3}$/.test(ai.currency) ? ai.currency : 'USD',
        inputPrice: price(ai.input_price_per_million) ? ai.input_price_per_million : 0,
        outputPrice: price(ai.output_price_per_million) ? ai.output_price_per_million : 0 };
      doc.days[day] ||= empty();
      count(doc, day, { requests: 1 });
      doc.pending.push(entry);
      try { save(doc); } catch (_) { throw unavailable(); }
      return entry.id;
    },
    finish(id, { ok, usage } = {}) {
      const doc = read();
      const entry = doc.pending.find((item) => item.id === id);
      if (!entry) return; // A retried finish after a visible commit is idempotent.
      const known = validUsage(usage);
      const priced = known && (entry.inputPrice > 0 || entry.outputPrice > 0);
      count(doc, entry.day, {
        [ok === true ? 'success' : 'error']: 1,
        [known ? 'knownUsage' : 'unknownUsage']: 1,
        ...(known ? { inputTokens: usage.prompt_tokens, outputTokens: usage.completion_tokens,
          unpricedUsage: priced ? 0 : 1 } : {}),
      }, priced ? { currency: entry.currency,
        amount: (usage.prompt_tokens * entry.inputPrice + usage.completion_tokens * entry.outputPrice) / 1000000 } : null);
      doc.pending = doc.pending.filter((item) => item.id !== id);
      save(doc);
    },
    getUsage() {
      const doc = read();
      return { version: 1, totals: doc.totals, days: Object.entries(doc.days).sort(([a], [b]) => b.localeCompare(a))
        .map(([date, row]) => ({ date, ...row })), pending: doc.pending.length, retentionDays: RETENTION_DAYS };
    },
  };
}
// Store methods are read at call time so isolated test stores can be injected.
const usage = createUsage(require('./store'));
module.exports = { createUsage, ...usage, RETENTION_DAYS };
