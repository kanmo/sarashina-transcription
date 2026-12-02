import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';

test('manifest references loadable extension files', () => {
  const root = new URL('../dist/', import.meta.url);
  const manifest = JSON.parse(readFileSync(new URL('manifest.json', root)));
  for (const path of [manifest.background.service_worker, manifest.action.default_popup,
    manifest.options_ui.page, ...Object.values(manifest.icons)]) {
    assert.ok(existsSync(new URL(path, root)), path);
  }
});

test('worker restores the next unread part and cancels playback on navigation', async t => {
  const saved = {};
  const listeners = {};
  const event = name => ({addListener: fn => { listeners[name] = fn; }});
  const base = 'chrome-extension://test/';
  let offscreen = false;
  let jobId;
  const starts = [];
  globalThis.chrome = {
    storage: {local: {setAccessLevel: async () => {}, get: async () => ({rememberedKey: 'test'})}, session: {
      get: async () => ({...saved}),
      set: async values => Object.assign(saved, structuredClone(values)),
      remove: async keys => { for (const key of keys) { delete saved[key]; } }
    }},
    runtime: {
      id: 'test', getURL: name => base + name,
      getContexts: async () => offscreen ? [{}] : [],
      sendMessage: async msg => {
        if (msg.type === 'start') {
          starts.push(msg);
          jobId = msg.id;
        }
        return {id: jobId};
      },
      onMessage: event('message')
    },
    offscreen: {
      createDocument: async () => { offscreen = true; },
      closeDocument: async () => { offscreen = false; jobId = undefined; }
    },
    scripting: {executeScript: async () => [{documentId: 'article', result: ['題名', '長い本文。'.repeat(300)]}]},
    alarms: {create: async () => {}, clear: async () => {}, onAlarm: event('alarm')},
    action: {setBadgeText: async () => {}},
    tabs: {sendMessage: async () => {}, onRemoved: event('removed')},
    webNavigation: {onCommitted: event('committed'), onHistoryStateUpdated: event('history')}
  };
  t.after(() => { delete globalThis.chrome; });
  await import('../dist/background.js');
  const command = (type, page = 'popup.html', data = {}) => new Promise(resolve =>
    listeners.message({target: 'worker', type, tabId: 7, ...data}, {id: 'test', url: base + page}, resolve));
  assert.equal((await command('status')).speed, 1);
  await command('speed', 'popup.html', {speed: 1.25});
  assert.deepEqual(await command('start'), {});
  assert.equal(starts[0].speed, 1.25);
  assert.equal(starts.length, 1);
  const id = saved.job.id;
  await command('progress', 'player.html', {id, index: 1});
  await command('pause');
  assert.equal(saved.job.paused, true);
  await command('speed', 'popup.html', {speed: 2});
  offscreen = false;
  jobId = undefined;
  await command('resume');
  assert.equal(starts.at(-1).index, 1);
  assert.equal(starts.at(-1).speed, 2);

  assert.equal((await command('reserve', 'player.html', {id})).key, 'test');
  const startsBeforeLeaving = saved.starts.slice();
  listeners.committed({frameId: 0, tabId: 7, documentId: 'next'});
  assert.equal((await command('status')).job, undefined);
  assert.deepEqual(saved.starts, startsBeforeLeaving);
  assert.equal(offscreen, false);
  assert.ok((await command('reserve', 'player.html', {id})).error);
});
