import test from 'node:test';
import assert from 'node:assert/strict';

for (const initialKey of ['', 'existing']) {
  test('delete follows registration when initially ' + (initialKey ? 'registered' : 'empty'), async t => {
    const elements = {form: {}, fieldset: {}, key: {}, status: {}, remove: {}, remember: {}};
    let apiKey = initialKey;
    globalThis.document = {
      getElementById: id => elements[id],
      querySelector: selector => elements[selector]
    };
    const local = {};
    globalThis.chrome = {storage: {local: {
      setAccessLevel: async () => {},
      get: async () => local,
      set: async values => Object.assign(local, values),
      remove: async name => { delete local[name]; }
    }, session: {
      get: async () => ({apiKey}),
      set: async values => { apiKey = values.apiKey; },
      remove: async () => { apiKey = undefined; }
    }}};
    t.after(() => { delete globalThis.chrome; delete globalThis.document; });
    await import('../dist/options.js?initial=' + initialKey);
    assert.equal(elements.remove.disabled, !initialKey);
    elements.key.value = 'new';
    await elements.form.onsubmit({preventDefault() {}});
    assert.equal(elements.remove.disabled, false);
    elements.remember.checked = true;
    await elements.form.onsubmit({preventDefault() {}});
    assert.equal(local.rememberedKey, 'new');
    assert.equal(apiKey, undefined);
    await elements.remove.onclick();
    assert.equal(local.rememberedKey, undefined);
    assert.equal(elements.remove.disabled, true);
  });
}
