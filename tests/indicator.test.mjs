import test from 'node:test';
import assert from 'node:assert/strict';

test('article indicator shows live requests, quota countdown and clears on finish', async t => {
  let update;
  let label;
  const host = {
    style: {}, setAttribute() {}, attachShadow: () => ({append: node => { label = node; }}),
    remove() { this.isConnected = false; }
  };
  globalThis.document = {
    createElement: tag => tag === 'div' ? host : {style: {}, setAttribute() {}},
    documentElement: {append: node => { node.isConnected = true; }}
  };
  globalThis.chrome = {runtime: {onMessage: {
    addListener: fn => { update = fn; },
    removeListener: () => { update = undefined; }
  }}};
  t.after(() => { delete globalThis.document; delete globalThis.chrome; });
  t.mock.timers.enable({apis: ['Date', 'setInterval']});
  await import('../dist/indicator.js');
  assert.equal(host.isConnected, true);
  assert.equal(label.textContent, '音声を取得中…');
  const show = stats => update({target: 'reader-indicator', ...stats});
  show({active: 4, waiting: 0, until: 0});
  assert.equal(host.isConnected, true);
  assert.match(label.textContent, /通信中 4件/);
  show({active: 0, waiting: 2, until: Date.now() + 3000});
  t.mock.timers.tick(1000);
  assert.match(label.textContent, /送信待ち 2件・次の送信まで2秒/);
  show({active: 0, waiting: 0, until: 0});
  assert.equal(host.isConnected, false);
  show({active: 1, waiting: 0, until: 0});
  assert.equal(host.isConnected, true);
  assert.match(label.textContent, /音声を取得中… 通信中 1件/);
  show({finished: true});
  assert.equal(host.isConnected, false);
  assert.equal(update, undefined);
});
