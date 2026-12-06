'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const root = path.resolve(__dirname, '../../../..');
const parser = require(root + '/lib/twscrape-timeline');
const { createOutbox } = require(root + '/lib/outbox');
const telegram = require(root + '/lib/telegram');
const author = { __typename: 'User', rest_id: '10', core: { screen_name: 'alice', name: 'Alice' } };
function tweet(id, text) { return { __typename: 'Tweet', rest_id: id, legacy: { id_str: id, user_id_str: '10', full_text: text,
  created_at: 'Fri Oct 23 10:00:00 +0000 2026' }, core: { user_results: { result: author } } }; }
function page(tweets) { return { data: { user: { result: { __typename: 'User', rest_id: '10', timeline: { timeline: { instructions: [
  { type: 'TimelineAddEntries', entries: tweets.map((result) => ({ entryId: 'tweet-' + result.rest_id, content: { itemContent: { itemType: 'TimelineTweet', tweet_results: { result } } } })) },
  { type: 'TimelineTerminateTimeline', direction: 'Bottom' },
] } } } } } }; }
const parse = (value) => parser.parseTimelinePage(value, { userId: '10', username: 'alice' });
const outputs = [];
for (const [label, text] of [['control-character', 'Complete\u0001body'], ['unpaired-surrogate', 'Complete\ud800body']]) {
  const parsed = parse(page([tweet('2', text)]));
  const files = new Map();
  const store = { readState: (name) => files.has(name) ? { status: 'ok', value: structuredClone(files.get(name)) } : { status: 'missing' },
    writeJSON: (name, value) => files.set(name, structuredClone(value)) };
  const box = createOutbox(store, 200); box.baseline('alice', ['1'], '1');
  box.capture('alice', parsed.tweets, 'a'.repeat(64), null, '2', { targets: [{ destination: 'a'.repeat(64), chat_id: '1' }] });
  const restored = createOutbox(store, 200);
  let planError;
  try { telegram.planTweet(restored.get('alice').pending[0], 'alice'); } catch (error) { planError = error.message; }
  assert.ok(planError); assert.equal(restored.get('alice').acquisitionWatermark, '2');
  outputs.push({ label, parsed: true, checkpoint: restored.get('alice').acquisitionWatermark,
    durablePending: restored.get('alice').pending.length, planError });
}
const good = tweet('2', 'Complete normal parent');
assert.equal(parse(page([good])).tweets.length, 1);
const withNullBlock = structuredClone(good);
withNullBlock.article = { article_results: { result: { rest_id: '55', title: 'Optional article', content_state: { blocks: [null] } } } };
let optionalError;
try { parse(page([withNullBlock])); } catch (error) { optionalError = { name: error.name, message: error.message }; }
assert.ok(optionalError);
outputs.push({ label: 'null-optional-article-block', baselineParentAccepted: true, optionalError });
console.log(JSON.stringify(outputs, null, 2));
