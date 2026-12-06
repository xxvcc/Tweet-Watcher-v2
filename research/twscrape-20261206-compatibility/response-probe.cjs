'use strict';

// Public upstream fixtures must be hash-checked and normalized with Python's
// bridge.preserve_ids before this process reads them. No network or state writes.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const [repository, fixtures] = process.argv.slice(2);
if (!repository || !fixtures) {
  throw new Error('Usage: node response-probe.cjs PROJECT_ROOT NORMALIZED_FIXTURE_DIR');
}
const parser = require(path.join(path.resolve(repository), 'lib/twscrape-timeline.js'));
const expected = {
  user_by_login: null,
  user_tweets: 21,
  user_tweets_and_replies: 23,
  list_timeline: 99,
  search: 20,
  tweet_details: 37,
  list_members: 0,
};
const results = [];
for (const [name, count] of Object.entries(expected)) {
  const data = JSON.parse(fs.readFileSync(path.join(fixtures, `normalized_raw_${name}.json`), 'utf8'));
  const value = name === 'user_by_login' ? parser.parseUser(data, 'XDevelopers')
    : name === 'user_tweets' || name === 'user_tweets_and_replies'
      ? parser.parseTimelinePage(data, { username: 'XDevelopers', userId: '2244994945' })
      : name === 'list_timeline' ? parser.parseSourcePage(data, { source_type: 'list', list_id: '123' })
        : name === 'search' ? parser.parseSourcePage(data, { source_type: 'search', query: 'synthetic' })
          : name === 'tweet_details' ? parser.parseDetailPage(data)
            : parser.parseListMembersPage(data, '123');
  if (count !== null) {
    assert.equal(value.tweets.length, count, name);
    assert.ok(value.nextCursor, name);
    assert.equal(value.exhausted, false, name);
  }
  if (name === 'list_members') assert.equal(value.users.length, 20);
  if (name === 'tweet_details') assert.equal(value.boundaryIds.length, 0);
  results.push({
    fixture: name, ok: true, tweets: value.tweets?.length, users: value.users?.length,
    boundaryIds: value.boundaryIds?.length, hasCursor: !!value.nextCursor, exhausted: value.exhausted,
  });
}
console.log(JSON.stringify(results, null, 2));
