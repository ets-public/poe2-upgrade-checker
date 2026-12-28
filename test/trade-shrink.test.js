'use strict';

const test = require('node:test');
const assert = require('node:assert');
const T = require('../src/core/trade');

const f = (id, weight) => (weight == null ? { id, disabled: false } : { id, value: { weight }, disabled: false });
// shaped like the Path of Building search from the log that the trade site called too complex
const pobBody = () => ({ query: { status: { option: 'available' }, filters: { type_filters: { filters: { category: { option: 'accessory.ring' } } } }, stats: [
  { type: 'weight', value: { min: 50 }, filters: [f('a', 1.2), f('b', 7.9), f('c', 2.3), f('d', 0.4), f('e', 5)] },
  { type: 'and', filters: [] },
  { type: 'count', value: { min: 2 }, filters: [f('b'), f('c'), f('x')] },
  { type: 'not', filters: [f('ign1'), f('ign2')] },
] }, sort: { 'statgroup.0': 'desc' } });

test('shrinkQuery drops empty groups, then ignored stats, then halves the biggest group', () => {
  const b0 = pobBody();
  const b1 = T.shrinkQuery(b0);
  assert.deepStrictEqual(b1.query.stats.map((g) => g.type), ['weight', 'count', 'not'], 'the empty "and" group goes first');
  assert.strictEqual(b0.query.stats.length, 4, 'the original body is left alone');
  const b2 = T.shrinkQuery(b1);
  assert.deepStrictEqual(b2.query.stats.map((g) => g.type), ['weight', 'count'], 'then the ignored stats');
  const b3 = T.shrinkQuery(b2);
  assert.deepStrictEqual(b3.query.stats[0].filters.map((x) => x.id), ['b', 'e', 'c'], 'the weight group keeps its heaviest');
  assert.ok(T.statFilterCount(b3) < T.statFilterCount(b2));
  // the rest of the search (category, sort, status) is kept
  assert.deepStrictEqual(b3.query.filters, b0.query.filters);
  assert.deepStrictEqual(b3.sort, b0.sort);
});

test('shrinkQuery keeps a count group possible and stops at one filter', () => {
  let b = { query: { stats: [{ type: 'count', value: { min: 3 }, filters: [f('a'), f('b'), f('c'), f('d')] }] } };
  b = T.shrinkQuery(b);
  assert.strictEqual(b.query.stats[0].filters.length, 2);
  assert.strictEqual(b.query.stats[0].value.min, 2, 'never needs more than it has');
  b = T.shrinkQuery(b);
  assert.strictEqual(T.statFilterCount(b), 1);
  assert.strictEqual(T.shrinkQuery(b), null, 'nothing left to drop');
  assert.strictEqual(T.shrinkQuery({ query: { stats: [] } }), null);
  assert.strictEqual(T.shrinkQuery(null), null);
});

test('shrinkQuery always ends: every step has fewer stat filters or groups', () => {
  let b = pobBody(); let steps = 0;
  for (;;) {
    const n = T.statFilterCount(b) * 10 + b.query.stats.length;
    const s = T.shrinkQuery(b);
    if (!s) break;
    assert.ok(T.statFilterCount(s) * 10 + s.query.stats.length < n);
    b = s; steps++;
    assert.ok(steps < 20);
  }
  assert.ok(T.statFilterCount(b) <= 1);
  // with one-filter groups left, the score group is the one kept
  const two = { query: { stats: [{ type: 'weight', value: { min: 1 }, filters: [f('a', 2)] }, { type: 'count', value: { min: 1 }, filters: [f('b')] }] } };
  assert.deepStrictEqual(T.shrinkQuery(two).query.stats.map((g) => g.type), ['weight']);
});

test('shrinkQuery never drops a must-have stat', () => {
  let b = { mustHaveIds: ['bleed'], query: { stats: [
    { type: 'weight', value: { min: 1 }, filters: [f('a', 1), f('b', 4), f('c', 2), f('d', 3)] },
    { type: 'and', filters: [f('bleed')] },
  ] } };
  for (let i = 0; i < 12; i++) {
    const s = T.shrinkQuery(b);
    if (!s) break;
    b = s;
    assert.ok(b.query.stats.some((g) => (g.filters || []).some((x) => x.id === 'bleed')), 'the required stat stays');
  }
  assert.ok(b.query.stats.some((g) => (g.filters || []).some((x) => x.id === 'bleed')));
  assert.strictEqual(T.shrinkQuery(b), null, 'nothing else is left to drop');
});

test('searchArea names the part of the app from a search label, never the search', () => {
  assert.strictEqual(T.searchArea('price L0'), 'price');
  assert.strictEqual(T.searchArea('pob Ring 2 size5'), 'pob');
  assert.strictEqual(T.searchArea('gear L0 size4'), 'gear');
  assert.strictEqual(T.searchArea('spend gear Belt'), 'spend');
  assert.strictEqual(T.searchArea('history My search'), 'saved');
  assert.strictEqual(T.searchArea('unique Headhunter'), 'other');
  assert.strictEqual(T.searchArea(undefined), 'other');
  assert.ok(T.COMPLEX_WHERE.includes('other'));
});

test('the worker and the app agree on the "too many filters" parts', () => {
  const fs = require('fs'); const path = require('path');
  const worker = fs.readFileSync(path.join(__dirname, '..', 'worker', 'site-worker.js'), 'utf8');
  const m = worker.match(/const TRADE_COMPLEX = (\[[^\]]+\])/);
  assert.ok(m);
  assert.deepStrictEqual(JSON.parse(m[1].replace(/'/g, '"')), [...T.COMPLEX_WHERE, 'fixed']);
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'migrations', 'stats', '0004_trade_complex.sql')));
});

// runSearch against a fake trade site that calls anything over `limit` stat filters too complex
const Module = require('module');
function fakeSearch(limit) {
  const sent = []; const problems = []; const complex = [];
  const net = { fetch: async (url, o) => {
    const body = JSON.parse(o.body); sent.push(T.statFilterCount(body));
    const ok = T.statFilterCount(body) <= limit;
    const json = ok ? { id: 'abc', total: 12, result: [] } : { error: { code: 2, message: 'Query is too complex. Please reduce the amount of filters used.' } };
    return { ok, status: ok ? 200 : 400, json: async () => json, headers: { get: () => null } };
  } };
  const fake = { app: { getVersion: () => '0.5.10', isPackaged: false }, net, BrowserWindow: function () {}, ipcMain: { on() {}, handle() {} }, shell: {} };
  const load = Module._load;
  Module._load = function (req, ...rest) { return req === 'electron' ? fake : load.call(this, req, ...rest); };
  let S;
  try {
    delete require.cache[require.resolve('../src/features/search')];
    const C = { inGame: (fn) => fn, G: () => ({ short: 'PoE2' }), tg: () => 'poe2', store: { activeGame: () => 'poe2', settings: {}, data: {} }, log: () => {}, signedIn: async () => false,
      usage: { count() {}, problem: (w, why) => problems.push(why), complex: (where) => complex.push(where) } };
    S = require('../src/features/search')(C);
  } finally { Module._load = load; }
  return { S, sent, problems, complex };
}
const priceBody = (n) => ({ query: { status: { option: 'available' }, stats: [{ type: 'and', filters: Array.from({ length: n }, (_, i) => f('s' + i)) }], filters: {} }, sort: { price: 'asc' } });

test('runSearch: a search the site calls too complex goes out again with fewer filters', async () => {
  const { S, sent, problems, complex } = fakeSearch(3);
  const r = await S.runSearch('Standard', priceBody(8), 'price L0');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.total, 12);
  assert.strictEqual(r.shrunk, true);
  assert.deepStrictEqual(sent, [8, 4, 2]);
  assert.deepStrictEqual(problems, [], 'a search that worked in the end is no failure');
  assert.deepStrictEqual(complex, ['fixed']);
});

test('runSearch: a caller with its own smaller sizes still gets tooComplex back', async () => {
  const { S, sent, problems } = fakeSearch(3);
  const r = await S.runSearch('Standard', priceBody(8), 'gear L0', { shrinkable: true });
  assert.strictEqual(r.tooComplex, true);
  assert.deepStrictEqual(sent, [8]);
  assert.deepStrictEqual(problems, []);
});

test('runSearch: background checks are never changed, and a hopeless search is counted once with its part', async () => {
  const bg = fakeSearch(0);
  const r1 = await bg.S.runSearch('Standard', priceBody(4), 'alert x', { background: true, maxWait: 0 });
  assert.strictEqual(r1.tooComplex, true);
  assert.deepStrictEqual(bg.sent, [4]);
  const { S, sent, problems, complex } = fakeSearch(0);
  const r = await S.runSearch('Standard', priceBody(4), 'similar L0');
  assert.strictEqual(r.tooComplex, true);
  assert.deepStrictEqual(sent, [4, 2, 1]);
  assert.deepStrictEqual(problems, ['complex']);
  assert.deepStrictEqual(complex, ['similar']);
});
