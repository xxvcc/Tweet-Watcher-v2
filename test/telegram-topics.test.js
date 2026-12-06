'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const tg = require('../lib/telegram');
const runtime = require('../lib/runtime');
const photo = 'https://pbs.twimg.com/media/example.jpg';
const video = 'https://video.twimg.com/ext_tw_video/123/pu/vid/video.mp4';

test('every supported Telegram message method carries the selected topic', async (t) => {
  t.mock.method(runtime, 'blocked', () => null);
  const requests = [];
  t.mock.method(global, 'fetch', async (url, options) => {
    requests.push({ url, body: options.body });
    return { status: 200, json: async () => ({ ok: true, result: url.endsWith('sendMediaGroup')
      ? [{ message_id: 1 }, { message_id: 2 }] : { message_id: 1 } }) };
  });
  for (const part of [{ kind: 'text', text: 'sample' }, { kind: 'photo', url: photo }, { kind: 'video', url: video },
    { kind: 'animation', url: video }, { kind: 'album', media: [{ type: 'photo', url: photo }, { type: 'photo', url: photo }] }]) {
    assert.equal((await tg.sendTweetPart({ botToken: 'synthetic', chatId: '-100', threadId: 42, part })).ok, true);
  }
  assert.equal(requests.length, 5);
  for (const request of requests) {
    assert.equal(request.body.get('chat_id'), '-100');
    assert.equal(request.body.get('message_thread_id'), '42');
  }
  await tg.sendMessage({ botToken: 'synthetic', chatId: '-100', text: 'global' });
  assert.equal(requests.at(-1).body.has('message_thread_id'), false);
});

test('invalid topic IDs and disabled runtime never reach Telegram', async (t) => {
  const blocker = t.mock.method(runtime, 'blocked', () => null);
  let calls = 0;
  t.mock.method(global, 'fetch', async () => { calls++; throw new Error('unexpected'); });
  for (const threadId of [0, -1, '42', null, 1.1, NaN, Number.MAX_SAFE_INTEGER + 1]) {
    const result = await tg.sendMessage({ botToken: 'synthetic', chatId: '-100', threadId, text: 'sample' });
    assert.equal(result.ok, false);
    assert.equal(result.permanent, true);
  }
  blocker.mock.mockImplementation(() => ({ ok: false, code: 'RUNTIME_DISABLED', message: 'disabled' }));
  assert.equal((await tg.sendMessage({ botToken: 'synthetic', chatId: '-100', threadId: 42, text: 'sample' })).code, 'RUNTIME_DISABLED');
  assert.equal(calls, 0);
});
