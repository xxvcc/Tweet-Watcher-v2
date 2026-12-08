'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const runtime = require('../lib/runtime');
const usage = require('../lib/ai-usage');
const cfg = { ai_base_url: 'https://private-provider.test/v1', ai_model: 'synthetic-model', ai_translation_enabled: true,
  automation: { digest: { ai: true } } };
const secrets = { ai_api_key: 'synthetic-private-key' };
const tweet = { text: 'Private synthetic input text', lang: 'en' };
const completion = (text = '合成中文译文。') => ({ choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: text } }] });

function setup(t, fetcher = async () => Response.json(completion())) {
  delete require.cache[require.resolve('../lib/translation')];
  t.mock.method(runtime, 'blocked', () => null);
  t.mock.method(usage, 'begin', () => 'synthetic-request');
  t.mock.method(usage, 'finish', () => {});
  t.mock.method(globalThis, 'fetch', fetcher);
  return require('../lib/translation');
}

function safeDiagnostics(answer, expected) {
  assert.ok(Number.isSafeInteger(answer.diagnostics.elapsedMs) && answer.diagnostics.elapsedMs >= 0);
  const { elapsedMs, ...details } = answer.diagnostics;
  assert.deepEqual(details, expected);
  assert.doesNotMatch(JSON.stringify(answer.diagnostics), /private|synthetic|https:|input text|译文/);
}

test('translation diagnostics measure monotonic elapsed time and distinguish requests from cache hits', async (t) => {
  let elapsed = 100, wall = 5000;
  t.mock.method(performance, 'now', () => elapsed);
  t.mock.method(Date, 'now', () => wall);
  const { translateTweet } = setup(t, async () => {
    elapsed += 125;
    wall -= 1000; // A wall clock correction must not change measured duration.
    return Response.json(completion());
  });
  const first = await translateTweet(tweet, cfg, secrets);
  assert.equal(first.ok, true);
  assert.equal(first.diagnostics.elapsedMs, 125);
  safeDiagnostics(first, { requests: 1, cacheHit: false, httpStatus: 200 });
  const cached = await translateTweet(tweet, cfg, secrets);
  assert.equal(cached.text, first.text);
  safeDiagnostics(cached, { requests: 0, cacheHit: true });
  assert.equal(fetch.mock.callCount(), 1);
});

test('disabled, invalid, overlong and unnecessary translation results record no request', async (t) => {
  const { translateTweet } = setup(t);
  for (const [input, config, key, code] of [
    [tweet, { ...cfg, ai_translation_enabled: false }, secrets, 'DISABLED'],
    [tweet, { ...cfg, paused: true }, secrets, 'DISABLED'],
    [tweet, { ...cfg, ai_model: '' }, secrets, 'INVALID_CONFIG'],
    [tweet, cfg, {}, 'INVALID_CONFIG'],
    [{ text: 'a'.repeat(12001) }, cfg, secrets, 'INPUT_LIMIT'],
    [{ text: '中文内容' }, cfg, secrets, 'NO_TRANSLATION_NEEDED'],
  ]) {
    const answer = await translateTweet(input, config, key);
    assert.equal(answer.code, code);
    safeDiagnostics(answer, { requests: 0, cacheHit: false });
  }
  runtime.blocked.mock.mockImplementation(() => ({ disabled: true }));
  const disabled = await translateTweet(tweet, cfg, secrets);
  assert.equal(disabled.code, 'RUNTIME_DISABLED');
  safeDiagnostics(disabled, { requests: 0, cacheHit: false });
  assert.equal(fetch.mock.callCount(), 0);
});

test('unchanged output records whether it came from a request or cache', async (t) => {
  const input = { text: '合成 API 更新。' };
  const { translateTweet } = setup(t, async () => Response.json(completion(input.text)));
  const first = await translateTweet(input, cfg, secrets);
  assert.equal(first.code, 'UNCHANGED');
  safeDiagnostics(first, { requests: 1, cacheHit: false, httpStatus: 200 });
  const second = await translateTweet(input, cfg, secrets);
  assert.equal(second.code, 'UNCHANGED');
  safeDiagnostics(second, { requests: 0, cacheHit: true });
});

test('HTTP failures retain status and backoff reports only remaining delay without inventing a new response', async (t) => {
  let now = 1000;
  t.mock.method(Date, 'now', () => now);
  const { translateTweet, summarizeTweets } = setup(t, async () => new Response('private provider body synthetic-private-key', { status: 429 }));
  const failed = await translateTweet(tweet, cfg, secrets);
  assert.equal(failed.code, 'REQUEST_FAILED');
  safeDiagnostics(failed, { requests: 1, cacheHit: false, httpStatus: 429 });
  assert.doesNotMatch(JSON.stringify(failed), /private provider|synthetic-private-key/);
  now += 12500;
  for (const answer of [await translateTweet({ text: 'Different input' }, cfg, secrets),
    await summarizeTweets([tweet], cfg, secrets)]) {
    assert.equal(answer.code, 'BACKOFF');
    safeDiagnostics(answer, { requests: 0, cacheHit: false, retryAfterMs: 47500 });
  }
  assert.equal(fetch.mock.callCount(), 1);
  now += 47500;
  fetch.mock.mockImplementation(async () => Response.json(completion()));
  const retried = await translateTweet(tweet, cfg, secrets);
  assert.equal(retried.ok, true);
  safeDiagnostics(retried, { requests: 1, cacheHit: false, httpStatus: 200 });
  safeDiagnostics(failed, { requests: 1, cacheHit: false, httpStatus: 429 });
});

test('malformed responses keep HTTP status while network exceptions expose no provider data', async (t) => {
  let mode = 0;
  const { translateTweet } = setup(t, async () => {
    if (mode === 0) return new Response('private invalid JSON synthetic-private-key');
    if (mode === 1) return Response.json(completion('private untranslated synthetic-private-key'));
    throw Object.assign(new Error('private network error synthetic-private-key'), { status: 401, httpStatus: 401 });
  });
  for (mode = 0; mode < 3; mode++) {
    const answer = await translateTweet(tweet, { ...cfg, ai_model: `model-${mode}` }, secrets);
    assert.equal(answer.code, mode === 2 ? 'REQUEST_FAILED' : 'INVALID_RESPONSE');
    safeDiagnostics(answer, { requests: 1, cacheHit: false, ...(mode < 2 ? { httpStatus: 200 } : {}) });
    assert.doesNotMatch(JSON.stringify(answer), /private|synthetic/);
  }
});

test('timeout before response headers reports the request and elapsed time without HTTP status', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let elapsed = 10;
  t.mock.method(performance, 'now', () => elapsed);
  const { translateTweet } = setup(t, async () => new Promise(() => {}));
  const pending = translateTweet(tweet, cfg, secrets);
  elapsed += 15000;
  t.mock.timers.tick(15000);
  const answer = await pending;
  assert.equal(answer.code, 'TIMEOUT');
  assert.equal(answer.diagnostics.elapsedMs, 15000);
  safeDiagnostics(answer, { requests: 1, cacheHit: false });
});

test('timeout while reading the response preserves the received HTTP status', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let cancelled = false;
  const { translateTweet } = setup(t, async () => new Response(new ReadableStream({ cancel() { cancelled = true; } })));
  const pending = translateTweet(tweet, cfg, secrets);
  await new Promise((resolve) => setImmediate(resolve));
  t.mock.timers.tick(15000);
  const answer = await pending;
  assert.equal(answer.code, 'TIMEOUT');
  assert.equal(cancelled, true);
  safeDiagnostics(answer, { requests: 1, cacheHit: false, httpStatus: 200 });
});

test('usage failures distinguish requests prevented from requests whose completion could not be recorded', async (t) => {
  const { translateTweet } = setup(t);
  usage.begin.mock.mockImplementation(() => { throw new Error('private accounting error'); });
  const prevented = await translateTweet(tweet, cfg, secrets);
  assert.equal(prevented.code, 'USAGE_UNAVAILABLE');
  safeDiagnostics(prevented, { requests: 0, cacheHit: false });
  usage.begin.mock.mockImplementation(() => 'synthetic-request');
  usage.finish.mock.mockImplementation(() => { throw new Error('private accounting error'); });
  const executed = await translateTweet(tweet, { ...cfg, ai_model: 'other-model' }, secrets);
  assert.equal(executed.code, 'USAGE_WRITE');
  safeDiagnostics(executed, { requests: 1, cacheHit: false, httpStatus: 200 });
  assert.equal(fetch.mock.callCount(), 1);
});

test('summaries report request, cache, gating and output-validation diagnostics', async (t) => {
  const { summarizeTweets } = setup(t);
  const first = await summarizeTweets([tweet], cfg, secrets);
  assert.equal(first.ok, true);
  safeDiagnostics(first, { requests: 1, cacheHit: false, httpStatus: 200 });
  safeDiagnostics(await summarizeTweets([tweet], cfg, secrets), { requests: 0, cacheHit: true });
  for (const [tweets, config, code] of [[[], cfg, 'INPUT_LIMIT'], [[tweet], { ...cfg, paused: true }, 'DISABLED'],
    [[tweet], { ...cfg, ai_model: '' }, 'INVALID_CONFIG']]) {
    const answer = await summarizeTweets(tweets, config, secrets);
    assert.equal(answer.code, code);
    safeDiagnostics(answer, { requests: 0, cacheHit: false });
  }
  fetch.mock.mockImplementation(async () => Response.json({ choices: [] }));
  const invalid = await summarizeTweets([{ text: 'Other text' }], cfg, secrets);
  assert.equal(invalid.code, 'INVALID_RESPONSE');
  safeDiagnostics(invalid, { requests: 1, cacheHit: false, httpStatus: 200 });
});
