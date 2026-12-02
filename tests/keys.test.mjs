import assert from "node:assert/strict";
import test from "node:test";
import { readKey, saveKey, deleteKey, KeyMode } from "../dist/keys.js";

function storage(data) {
  return {
    get: async key => ({ [key]: data[key] }),
    set: async values => Object.assign(data, values),
    remove: async key => { delete data[key]; },
    setAccessLevel: async options => assert.equal(options.accessLevel, "TRUSTED_CONTEXTS")
  };
}

test("switches retention, survives session loss and deletes both copies", async t => {
  const local = {};
  const session = { apiKey: "old", retryAt: 10 };
  globalThis.chrome = { storage: { local: storage(local), session: storage(session) } };
  t.after(() => { delete globalThis.chrome; });
  assert.deepEqual(await readKey(), { key: "old", mode: KeyMode.Session });
  const failure = t.mock.method(chrome.storage.local, "set", async () => {
    throw new Error("write failed");
  });
  await assert.rejects(saveKey("", KeyMode.Device), /write failed/);
  assert.equal(session.apiKey, "old");
  failure.mock.restore();
  await saveKey("", KeyMode.Device);
  assert.equal(local.rememberedKey, "old");
  assert.equal(session.apiKey, undefined);
  chrome.storage.session = storage({});
  assert.deepEqual(await readKey(), { key: "old", mode: KeyMode.Device });
  chrome.storage.session = storage(session);
  await saveKey("new", KeyMode.Session);
  assert.deepEqual(local, {});
  assert.equal(session.apiKey, "new");
  await deleteKey();
  assert.deepEqual(session, { retryAt: 10 });
  assert.equal((await readKey()).key, undefined);
  await saveKey("other", KeyMode.Device);
  await deleteKey();
  assert.deepEqual(local, {});
});
