const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

// Exercise the real async hook with deterministic state and network substitutes.
function hookHarness() {
  const state = [];
  let cursor = 0;
  let response;
  const exports = {};
  const react = {
    useState(initial) {
      const index = cursor++;
      if (!(index in state)) state[index] = initial;
      return [state[index], value => { state[index] = value; }];
    },
    useCallback: callback => callback,
    useEffect: () => {},
  };
  const source = fs.readFileSync('src/hooks/useCrypto.ts', 'utf8');
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText, {
    exports,
    require: name => { assert.equal(name, 'react'); return react; },
    fetch: async () => { if (response instanceof Error) throw response; return response; },
  });
  return {
    render() { cursor = 0; return exports.useCryptoData(); },
    respond(value) { response = value; },
  };
}

test('success, rate limit, network failure and recovery carry honest timestamps', async () => {
  const h = hookHarness();
  const live = [{ id: 'test-asset', current_price: 123 }];
  h.respond({ ok: true, json: async () => live });
  await h.render().refresh();
  assert.equal(h.render().data, live);
  assert.ok(h.render().lastUpdated);
  assert.equal(h.render().error, null);
  for (const failure of [{ ok: false }, new Error('offline')]) {
    h.respond(failure);
    await h.render().refresh();
    assert.equal(h.render().lastUpdated, null);
    assert.equal(h.render().error, 'Using demo data');
    assert.ok(h.render().data.length > 0);
    assert.equal(h.render().loading, false);
  }
  h.respond({ ok: true, json: async () => live });
  await h.render().refresh();
  assert.equal(h.render().error, null);
  assert.equal(h.render().data, live);
  assert.ok(h.render().lastUpdated);
});
