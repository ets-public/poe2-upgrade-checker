'use strict';

// Since PoE2 1.0 the trade site refuses every weighted search when you're signed out, even one with a
// single stat ("Query is too complex... Logging in will increase this limit."), while count and "and"
// groups with 10 stats go through (checked on the live site 2026-12-26). Dropping filters can't fix it.
const test = require('node:test');
const assert = require('node:assert');
const Module = require('module');
const T = require('../src/core/trade');

const f = (id, weight) => (weight == null ? { id, value: { min: 1 }, disabled: false } : { id, value: { weight }, disabled: false });
const REFUSED = 'Query is too complex. Please reduce the amount of filters used.\nLogging in will increase this limit.';
// a fake trade site that behaves like the real one: signed out, no weight groups at all
function fakeSite(signedIn = false) {
  const sent = []; const problems = []; const complex = [];
  const net = { fetch: async (url, o) => {
    const body = JSON.parse(o.body); sent.push(body.query.stats.map((g) => `${g.type}:${g.filters.length}`).join(' '));
    const ok = signedIn || !body.query.stats.some((g) => /^weight/.test(g.type));
    const json = ok ? { id: 'abc', total: 12, result: [] } : { error: { code: 2, message: REFUSED } };
    return { ok, status: ok ? 200 : 400, json: async () => json, headers: { get: () => null } };
  } };
  const fake = { app: { getVersion: () => '0.5.13', isPackaged: false }, net, BrowserWindow: function () {}, ipcMain: { on() {}, handle() {} }, shell: {} };
  const load = Module._load;
  Module._load = function (req, ...rest) { return req === 'electron' ? fake : load.call(this, req, ...rest); };
  let S;
  try {
    delete require.cache[require.resolve('../src/features/search')];
    const C = { inGame: (fn) => fn, G: () => ({ short: 'PoE2' }), tg: () => 'poe2', store: { activeGame: () => 'poe2', settings: {}, data: {} }, log: () => {}, signedIn: async () => signedIn,
      usage: { count() {}, problem: (w, why) => problems.push(why), complex: (where) => complex.push(where) } };
    S = require('../src/features/search')(C);
  } finally { Module._load = load; }
  return { S, sent, problems, complex };
}
const weightBody = (n) => ({ query: { status: { option: 'securable' }, stats: [{ type: 'weight', value: { min: 10 }, filters: Array.from({ length: n }, (_, i) => f('w' + i, 5 - i * 0.1)) }], filters: {} }, sort: { 'statgroup.0': 'desc' } });

test('signed out: a refused weighted search is not shrunk (it never helps) and says to sign in', async () => {
  const { S, sent, problems, complex } = fakeSite(false);
  assert.strictEqual(S.weightRefusedAt, 0);
  const r = await S.runSearch('Standard', weightBody(6), 'weights');
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.tooComplex, true);
  assert.strictEqual(r.weightRefused, true);
  assert.match(r.error, /signed in/);
  assert.deepStrictEqual(sent, ['weight:6'], 'one search, not five');
  assert.deepStrictEqual(problems, ['complex']);
  assert.deepStrictEqual(complex, ['weights']);
  assert.ok(S.weightRefusedAt > 0, 'remembered, so the next search skips the weighted form');
});

test('signed out: a caller with a form of its own gets weightRefused back, uncounted', async () => {
  const { S, sent, problems, complex } = fakeSite(false);
  const r = await S.runSearch('Standard', weightBody(20), 'gear L0', { shrinkable: true });
  assert.strictEqual(r.weightRefused, true);
  assert.deepStrictEqual(sent, ['weight:20']);
  assert.deepStrictEqual(problems, []);
  assert.deepStrictEqual(complex, []);
});

test('signed out: searches without a weight group (count, and) are left as they were', async () => {
  const { S, sent } = fakeSite(false);
  const body = { query: { status: { option: 'securable' }, stats: [{ type: 'count', value: { min: 2 }, filters: [f('a'), f('b'), f('c')] }], filters: {} }, sort: { price: 'asc' } };
  const r = await S.runSearch('Standard', body, 'gear L0 size4');
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(sent, ['count:3']);
});

test('the gear search ladder ends in a form with no weight group, for every slot', () => {
  const { parseItem } = require('../src/core/parser');
  const gear = require('../src/core/gearscore');
  const texts = ['Minions deal #% increased Damage', '# to maximum Energy Shield', '# to maximum Life', '# to maximum Mana', '#% to Fire Resistance', '#% to Cold Resistance', '#% to Lightning Resistance', '# to Intelligence'];
  const ix = T.buildStatIndex({ result: ['explicit', 'implicit'].map((type) => ({ id: type, entries: texts.map((text, i) => ({ id: `${type}.s${i}`, text, type })) })) });
  const ring = parseItem('Item Class: Rings\nRarity: Rare\nPlague Circle\nIron Ring\n--------\nItem Level: 80\n--------\nMinions deal 27% increased Damage\n+40 to maximum Life');
  const smallest = T.GEAR_SEARCH_SIZES[T.GEAR_SEARCH_SIZES.length - 1];
  for (const imp of [1, 2, 5]) {
    const weights = gear.searchWeights('Ring', { build: 'djinn-varashta' }).map((w) => ({ ...w, imp }));
    const q = T.buildGearQuery(ring, { weights, statIndex: ix, ...smallest });
    assert.ok(!q.body.query.stats.some((g) => /^weight/.test(g.type)), `imp ${imp}: no weight group`);
    assert.ok(q.countOnly);
  }
});
