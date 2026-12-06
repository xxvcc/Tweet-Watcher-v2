'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createOutbox } = require('../lib/outbox');
const { defaults } = require('../lib/automation-settings');
const { planTweet } = require('../lib/telegram');
const destination = 'a'.repeat(64);

test('persisted undeliverable bodies remain readable and manually skippable after restart', () => {
  for (const routed of [false, true]) {
    for (const text of ['Old\u0001body', 'Old\ud800body']) {
      const files = new Map();
      const store = {
        readState: (name) => files.has(name) ? { status: 'ok', value: JSON.parse(files.get(name)) } : { status: 'missing' },
        writeJSON: (name, value) => files.set(name, JSON.stringify(value)),
      };
      const load = () => {
        const current = createOutbox(store, 200);
        current.configureHistory(defaults());
        return current;
      };
      const box = load();
      box.baseline('alice', ['1'], '1');
      box.capture('alice', [{ id: '2', text: 'Previously captured body' }], destination, null, '2',
        routed ? { targets: [{ destination, chat_id: '1' }] } : undefined);
      // Represent state produced by the old collector; do not rely on the new
      // acquisition path accepting an invalid body to build this fixture.
      const saved = JSON.parse(files.get('delivery_state.json'));
      saved.accounts.alice.pending[0].text = text;
      files.set('delivery_state.json', JSON.stringify(saved));
      const restored = load();
      assert.equal(restored.get('alice').pending[0].text, text);
      assert.equal(restored.messages().items[0].id, '2');
      assert.throws(() => planTweet(restored.get('alice').pending[0], 'alice'));
      assert.deepEqual(restored.messageAction('alice|2', 'skip'), { ok: true });
      const skipped = load();
      assert.equal(skipped.get('alice').pending.length, 0);
      assert.equal(skipped.get('alice').acquisitionWatermark, '2');
      assert.equal(skipped.messages().items[0].status, 'skipped');
      assert.equal((JSON.parse(files.get('delivery_state.json')).delivered || []).length, 0,
        'manual skip must not manufacture a Telegram acknowledgement');
    }
  }
});
