import test from 'node:test';
import assert from 'node:assert/strict';
import {splitArticle} from '../dist/text.js';
import {reserveSlot, setCooldown, synthesize} from '../dist/speech.js';

test('groups short opening text and keeps ordinary sentences whole', () => {
  assert.deepEqual(splitArticle(['題名', '記事の冒頭です。']), ['題名\n記事の冒頭です。']);
  const sentence = '文'.repeat(169) + '。';
  const chunks = splitArticle(['記事タイトル', sentence.repeat(5)]);
  assert.deepEqual(chunks, ['記事タイトル', Array(4).fill(sentence).join(' '), sentence]);
});

test('long articles preserve every character in order and respect both API bounds', () => {
  const blocks = ['題', '第一章。', '𠮷'.repeat(701), '第二章。'.repeat(500)];
  const parts = splitArticle(blocks);
  assert.equal(parts.join('').replace(/\s/gu, ''), blocks.join(''));
  assert.deepEqual(splitArticle(['題']), ['題。']);
  assert.ok(parts.every(part => Array.from(part).length >= 2 && Array.from(part).length <= 700));
  assert.deepEqual(splitArticle(['🌸', '  ']), []);
  assert.deepEqual(splitArticle(['①番目…です※🌸']), ['1番目、です']);
});

test('all readers share a rolling six-request budget and server cooldown', async t => {
  const saved = {};
  const store = {get: async () => saved, set: async value => Object.assign(saved, value)};
  const now = 20_000;
  t.mock.method(Date, 'now', () => now);
  assert.deepEqual(await reserveSlot(store, now), {wait: 0});
  assert.deepEqual(await reserveSlot(store, now), {wait: 10_000});
  await setCooldown(store, 75_000);
  await setCooldown(store, 1000);
  assert.deepEqual(await reserveSlot(store, now + 10_000), {wait: 65_000});
  assert.deepEqual(await reserveSlot(store, now + 75_000), {wait: 0});
});

test('429 uses Retry-After or a full minute when the header is unavailable', async t => {
  for (const [headers, delay] of [[{'Retry-After': '17'}, 17_000], [{}, 60_000]]) {
    const fake = t.mock.method(globalThis, 'fetch', async () => new Response(null, {status: 429, headers}));
    assert.deepEqual(await synthesize('本文', 'mock', new AbortController().signal), {delay});
    fake.mock.restore();
  }
});

const tick = () => new Promise(resolve => setImmediate(resolve));

test('serial generation buffers one part and preserves order across a retry', async t => {
  const pending = [];
  const played = [];
  const traffic = [];
  const checkpoints = [];
  let receive;
  let audio;
  let cooldown;
  class MockAudio {
    constructor() { audio = this; }
    async play() { played.push(this.src); }
    pause() {}
    load() {}
    removeAttribute() {}
  }
  globalThis.Audio = MockAudio;
  globalThis.chrome = {runtime: {
    id: 'extension',
    onMessage: {addListener: fn => { receive = fn; }},
    sendMessage: async msg => {
      if (msg.type === 'cooldown') {
        cooldown = msg.delay;
      }
      if (msg.type === 'traffic') {
        traffic.push(msg.active);
      }
      if (msg.type === 'progress') {
        checkpoints.push(msg.index);
      }
      return {key: 'mock'};
    }
  }};
  t.after(() => { delete globalThis.Audio; delete globalThis.chrome; });
  t.mock.timers.enable({apis: ['setTimeout', 'Date']});
  t.mock.method(URL, 'createObjectURL', blob => blob.label);
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    const label = JSON.parse(options.body).input;
    return new Promise(resolve => pending.push({
      label, ok: () => resolve({ok: true, blob: async () => ({label})}),
      limit: () => resolve(new Response(null, {status: 429, headers: {'Retry-After': '15'}}))
    }));
  });
  await import('../dist/player.js');
  const chunks = ['冒頭', '第二', '第三', '第四', '最後'];
  const command = (type, speed) => receive({type, speed, target: 'player', id: 'job', index: 0, chunks}, {id: 'extension'}, () => {});
  command('start');
  await tick();
  assert.deepEqual(pending.map(p => p.label), ['冒頭']);
  pending[0].ok();
  await tick();
  assert.deepEqual(played, ['冒頭']);
  assert.equal(audio.playbackRate, 1);
  command('speed', 1.5);
  assert.equal(audio.playbackRate, 1.5);
  assert.equal(audio.defaultPlaybackRate, 1.5);
  command('pause');
  command('resume');
  pending[1].limit();
  await tick();
  assert.equal(cooldown, 15000);
  await audio.onended();
  assert.equal(pending.length, 2);
  t.mock.timers.tick(15000);
  await tick();
  for (let i = 1; i < chunks.length; i++) {
    assert.equal(pending[i + 1].label, chunks[i]);
    pending[i + 1].ok();
    await tick();
    await audio.onended();
    await tick();
  }
  assert.equal(Math.max(...traffic), 1);
  assert.deepEqual(played, ['冒頭', ...chunks]);
  assert.deepEqual(checkpoints, [1, 2, 3, 4, 5]);
});
