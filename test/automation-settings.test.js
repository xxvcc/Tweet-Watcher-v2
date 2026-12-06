'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const config = require('../lib/config');
const settings = require('../lib/automation-settings');
const store = require('../lib/store');

function memoryStore(run) {
  const original = { readState: store.readState, writeJSON: store.writeJSON, removeJSON: store.removeJSON };
  const files = new Map();
  store.readState = (name) => files.has(name) ? { status: 'ok', value: structuredClone(files.get(name)) } : { status: 'missing' };
  store.writeJSON = (name, value) => files.set(name, structuredClone(value));
  store.removeJSON = (name) => files.delete(name);
  try { run(files); } finally { Object.assign(store, original); }
}
const targets = [{ id: 'news', chat_id: '-100123', label: '资讯', thread_id: 42 }];
const automation = { ...settings.defaults(), targets, groups: [{ id: 'tech', target_ids: ['news'] }] };
const base = { tg_chat_id: '123', paused: false, accounts: [], revision: 1 };
const secrets = { auth_token: '', ct0: '', tg_bot_token: 'synthetic-token', ai_api_key: '' };

test('old config gains disabled automation defaults and pause updates preserve routing', () => memoryStore((files) => {
  files.set('config.json', { ...base, accounts: ['alice'] });
  const old = config.getConfig();
  assert.deepEqual(old.automation, settings.defaults());
  assert.deepEqual(old.accounts, [{ username: 'alice', fetch_count: 10, check_interval: 300 }]);
  const accounts = config.normalizeAccounts([{ username: 'alice', group_id: 'tech', target_ids: [], delivery_mode: 'digest' }]);
  config.saveSettings({ ...base, automation, accounts }, secrets);
  config.saveConfig({ paused: true });
  const loaded = config.getConfig();
  assert.equal(loaded.paused, true);
  assert.deepEqual(loaded.accounts, accounts);
  assert.deepEqual(loaded.automation, settings.normalizeAutomation(automation));
  assert.equal(JSON.stringify(loaded).includes('synthetic-token'), false);
}));

test('routing cross references reject deleted targets and groups without changing settings', () => memoryStore((files) => {
  config.saveSettings({ ...base, automation, accounts: [{ username: 'alice', group_id: 'tech' }] }, secrets);
  const before = structuredClone(files.get('config.json'));
  for (const patch of [
    { automation: { ...automation, targets: [] } },
    { automation: { ...automation, groups: [] } },
    { accounts: [{ username: 'alice', target_ids: ['missing'] }] },
    { accounts: [{ username: 'alice', delivery_mode: 'silent' }] },
  ]) {
    assert.throws(() => config.saveSettings({ ...config.getConfig(), ...patch }, secrets), /非法配置/);
    assert.deepEqual(files.get('config.json'), before);
    assert.equal(files.has('config_transaction.json'), false);
  }
  files.set('config.json', { ...before, automation: { ...automation, groups: [] } });
  assert.throws(() => config.getConfig(), { code: 'DATA_CORRUPT' });
}));

test('automation rejects malformed IDs, times, bounds, aliases and hidden secret fields', () => {
  for (const value of [null, [], { targets: null }, { groups: null }, { history_days: 0 }, { history_limit: 5001 },
    { targets: [{ id: 'default', chat_id: '1' }] }, { targets: [{ id: 'a', chat_id: 123 }] },
    { targets: [{ id: 'a', chat_id: '0' }] }, { targets: [{ id: 'a', chat_id: '1', thread_id: '2' }] },
    { targets: [{ id: 'a', chat_id: '1', thread_id: Number.MAX_SAFE_INTEGER + 1 }] },
    { targets: [{ id: 'a', chat_id: '1', token: 'secret' }] },
    { targets: [{ id: 'a', chat_id: '1' }, { id: 'a', chat_id: '2' }] },
    { quiet_hours: { start: '24:00' } }, { quiet_hours: { timezone: 'Mars/Nope' } },
    { quiet_hours: { enabled: true, start: '08:00', end: '08:00' } },
    { digest: { interval_minutes: 1 } }, { digest: { max_items: 51 } },
    { alerts: { target_id: 'missing' } }, { alerts: { failure_threshold: 0 } },
    { ai: { input_price_per_million: NaN } }, { ai: { output_price_per_million: -1 } },
    { ai: { currency: 'usd' } }, { ai: { glossary: [{ source: 'same', target: 'a' }, { source: ' same ', target: 'b' }] } },
    { ai: { glossary: [{ source: 'term', target: 'bad\nvalue' }] } },
  ]) assert.equal(settings.validAutomation(value), false, JSON.stringify(value));
  assert.equal(settings.validAutomation(automation), true);
  assert.equal(config.validAccounts([{ username: 'alice', target_ids: ['news', 'news'] }]), false);
});

test('AI summaries require their own explicit model and credential even with translation disabled', () => memoryStore((files) => {
  const cfg = { ...base, automation: { digest: { ai: true } } };
  assert.throws(() => config.saveSettings(cfg, secrets), /非法配置/);
  assert.throws(() => config.saveSettings({ ...cfg, ai_model: 'test-model' }, secrets), /API Key/);
  config.saveSettings({ ...cfg, ai_model: 'test-model' }, { ...secrets, ai_api_key: 'synthetic-key' });
  assert.equal(config.getConfig().ai_translation_enabled, false);
  assert.equal(config.getConfig().automation.digest.ai, true);
  assert.throws(() => config.saveSecrets({ ai_api_key: '' }), /API Key/);
  files.set('secrets.json', secrets);
  assert.throws(() => config.getConfig(), { code: 'DATA_CORRUPT' });
}));
