'use strict';

const test = require('node:test');
const assert = require('node:assert');
const Module = require('module');
const T = require('../src/core/trade');

const st = (n, from = 0) => Array.from({ length: n }, (_, i) => ({ id: 's' + (from + i), value: { min: 1, max: 999 }, disabled: false }));
// category, rarity and listing age: the item filters every probe on 2026-12-31 had
const probe = (stats, extra = {}) => ({ query: { status: { option: 'available' }, stats, filters: {
  type_filters: { filters: { category: { option: 'armour.boots' }, rarity: { option: 'rare' } } }, trade_filters: { filters: { indexed: { option: '1week' } } }, ...extra } }, sort: { price: 'asc' } });

test('queryCost matches what the signed-out trade site took and refused (2026-12-31)', () => {
  const and = (n, from) => ({ type: 'and', filters: st(n, from) });
  const count = (n, min, from) => ({ type: 'count', value: { min }, filters: st(n, from) });
  const cases = [
    [probe([count(6, 1)]), true], [probe([count(7, 1)]), true], [probe([count(8, 1)]), true], [probe([count(8, 6)]), true], [probe([count(9, 8)]), true],
    [probe([count(10, 1)]), false], [probe([count(10, 5)]), false], [probe([count(10, 9)]), false], [probe([count(14, 1)]), false],
    [probe([and(6)]), true], [probe([and(10)]), true], [probe([and(11)]), false], [probe([and(12)]), false], [probe([and(14)]), false],
    [probe([and(3), count(5, 3, 3)]), true], [probe([and(4), count(5, 3, 4)]), false], [probe([and(5), count(5, 3, 5)]), false],
    [probe([and(2), and(2, 2), and(2, 4), and(2, 6)]), false],
    [probe([and(10)], { misc_filters: { filters: { corrupted: { option: 'false' } } } }), false],
    [probe([and(9)], { equipment_filters: { filters: { ev: { min: 100 } } } }), false],
    [probe([and(9)], { equipment_filters: { filters: { ev: { min: 100, max: 900 } } } }), false],
    [{ ...probe([and(10)]), query: { ...probe([and(10)]).query, type: 'Lizardscale Boots' } }, false],
  ];
  for (const [body, took] of cases) assert.strictEqual(T.queryCost(body) <= T.SIGNED_OUT_LIMIT, took, JSON.stringify(body.query.stats.map((g) => [g.type, g.filters.length])));
  // without rarity and listing age, 11 stats were taken
  const b = probe([and(11)]); delete b.query.filters.trade_filters; delete b.query.filters.type_filters.filters.rarity;
  assert.ok(T.queryCost(b) <= T.SIGNED_OUT_LIMIT);
});

// a rare weapon's price check: key stats all needed, the rest in a count group, DPS ranges, corrupted,
// twice corrupted and listing age (17 + 4 + 9 = way over 14)
const weaponPrice = () => ({ query: { status: { option: 'available' }, stats: [
  { type: 'and', filters: [{ id: 'key1', value: { min: 10 }, disabled: false }, { id: 'key2', value: { min: 10 }, disabled: false }] },
  { type: 'count', value: { min: 5 }, filters: st(6) },
], filters: {
  type_filters: { filters: { category: { option: 'weapon.bow' }, rarity: { option: 'rare' } } },
  equipment_filters: { filters: { pdps: { min: 200, max: 400 }, edps: { min: 100, max: 200 } } },
  misc_filters: { filters: { corrupted: { option: 'true' }, twice_corrupted: { option: 'false' } } },
  trade_filters: { filters: { indexed: { option: '3days' } } },
} }, sort: { price: 'asc' } });

test('fitQuery cuts the rest stats one at a time, keeps the key stats and what the item is', () => {
  const b0 = weaponPrice();
  assert.ok(T.queryCost(b0) > T.SIGNED_OUT_LIMIT);
  const { body, trimmed } = T.fitQuery(b0);
  assert.ok(trimmed > 0);
  assert.ok(T.queryCost(body) <= T.SIGNED_OUT_LIMIT, `cost ${T.queryCost(body)}`);
  // the other stats are cut from the end (the builders put the ones that matter most first); a count
  // group that then needs all it has becomes part of the "and" group (cheaper for the same search)
  assert.deepStrictEqual(body.query.stats.map((g) => [g.type, g.filters.map((f) => f.id)]), [['and', ['key1', 'key2', 's0', 's1']]]);
  assert.deepStrictEqual(body.query.filters, b0.query.filters, 'item filters stay while stats can go');
  assert.strictEqual(b0.query.stats[1].filters.length, 6, 'the original is left alone');
  // a search that already fits isn't touched
  const small = probe([{ type: 'and', filters: st(3) }]);
  assert.deepStrictEqual(T.fitQuery(small), { body: small, trimmed: 0 });
});

test('fitQuery drops item filters only when the stats are down to one, never what the item is', () => {
  const b0 = weaponPrice();
  b0.query.filters.misc_filters.filters.ilvl = { min: 80 };
  b0.query.filters.req_filters = { filters: { lvl: { max: 80 } } };
  const { body } = T.fitQuery(b0, 7);
  assert.ok(T.queryCost(body) <= 7);
  const f = body.query.filters;
  assert.strictEqual(f.type_filters.filters.category.option, 'weapon.bow');
  assert.strictEqual(f.type_filters.filters.rarity.option, 'rare');
  assert.strictEqual(f.misc_filters.filters.corrupted.option, 'true');
  assert.ok(!f.req_filters && !f.misc_filters.filters.ilvl && !f.misc_filters.filters.twice_corrupted, 'the least important went first');
  // at the very smallest it stops and lets the trade site answer
  const tiny = T.fitQuery(b0, 1);
  assert.ok(tiny.body.query.filters.type_filters.filters.category);
  assert.ok(T.queryCost(tiny.body) > 1);
});

test('fitQuery keeps must-have stats', () => {
  const b0 = weaponPrice(); b0.mustHaveIds = ['s5'];
  const { body } = T.fitQuery(b0, 9);
  assert.ok(body.query.stats.some((g) => g.filters.some((f) => f.id === 's5')));
});

// runSearch against a fake trade site that refuses by queryCost, like the real one signed out
function fakeSearch({ limit = T.SIGNED_OUT_LIMIT, signedIn = false } = {}) {
  const sent = []; const problems = []; const complex = [];
  const net = { fetch: async (url, o) => {
    const body = JSON.parse(o.body); sent.push(T.queryCost(body));
    const ok = T.queryCost(body) <= limit;
    const json = ok ? { id: 'abc', total: 12, result: [] } : { error: { code: 2, message: 'Query is too complex. Please reduce the amount of filters used.\nLogging in will increase this limit.' } };
    return { ok, status: ok ? 200 : 400, json: async () => json, headers: { get: () => null } };
  } };
  const fake = { app: { getVersion: () => '0.5.15', isPackaged: false }, net, BrowserWindow: function () {}, ipcMain: { on() {}, handle() {} }, shell: {} };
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

test('runSearch: a signed-out price check is fitted before it goes out, one search, no failure', async () => {
  const { S, sent, problems, complex } = fakeSearch();
  const r = await S.runSearch('Standard', weaponPrice(), 'price L0');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.shrunk, true, 'the price check says it searched on fewer stats');
  assert.strictEqual(sent.length, 1, 'no search spent on a refusal');
  assert.ok(sent[0] <= T.SIGNED_OUT_LIMIT);
  assert.deepStrictEqual(problems, []);
  assert.deepStrictEqual(complex, []);
});

test('runSearch: signed in, the search goes out as it is', async () => {
  const { S, sent } = fakeSearch({ limit: 100, signedIn: true });
  const r = await S.runSearch('Standard', weaponPrice(), 'price L0');
  assert.strictEqual(r.ok, true);
  assert.ok(!r.shrunk);
  assert.deepStrictEqual(sent, [T.queryCost(weaponPrice())]);
});

test('runSearch: when the site refuses less than the limit, later searches fit to less', async () => {
  const { S, sent, problems } = fakeSearch({ limit: 10 });
  const r1 = await S.runSearch('Standard', weaponPrice(), 'price L0');
  assert.strictEqual(r1.ok, true, 'made smaller after the refusal');
  assert.ok(sent[0] <= T.SIGNED_OUT_LIMIT && sent[0] > 10);
  assert.deepStrictEqual(problems, []);
  sent.length = 0;
  const r2 = await S.runSearch('Standard', weaponPrice(), 'price L0');
  assert.strictEqual(r2.ok, true);
  assert.strictEqual(sent.length, 1, 'the next one fits the lower limit straight away');
  assert.ok(sent[0] <= 10);
});

test('runSearch: when the stats are at their smallest, item filters go after a refusal', async () => {
  const { S, sent } = fakeSearch({ limit: 7 });
  const b = probe([{ type: 'and', filters: st(1) }], { misc_filters: { filters: { corrupted: { option: 'false' }, ilvl: { min: 80 }, quality: { min: 20 } } } });
  // cost 2 + 3 + 5 = 10: fits 14, refused at 7
  const r = await S.runSearch('Standard', b, 'similar L0');
  assert.strictEqual(r.ok, true);
  assert.ok(sent.length >= 2);
  assert.ok(sent[sent.length - 1] <= 7);
});
