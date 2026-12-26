'use strict';

const test = require('node:test');
const assert = require('node:assert');
const T = require('../src/core/trade');
const { parseItem } = require('../src/core/parser');
const gear = require('../src/core/gearscore');

test('gear search sizes shrink step by step and end in the count-only search a logged-out trade site accepts', () => {
  const texts = ['Minions deal #% increased Damage', '# to maximum Energy Shield', '# to maximum Life', '# to maximum Mana', '#% to Fire Resistance', '#% to Cold Resistance', '#% to Lightning Resistance', '#% to Chaos Resistance', '# to Intelligence', 'Minions have #% increased Critical Hit Chance', '# to Strength', '# to Dexterity'];
  const ix = T.buildStatIndex({ result: ['explicit', 'implicit'].map((type) => ({ id: type, entries: texts.map((text, i) => ({ id: `${type}.s${i}`, text, type })) })) });
  const ring = parseItem('Item Class: Rings\nRarity: Rare\nPlague Circle\nIron Ring\n--------\nItem Level: 80\n--------\nMinions deal 27% increased Damage\n+40 to maximum Life\n+30% to Fire Resistance\n+30% to Cold Resistance');
  const weights = gear.searchWeights('Ring', { build: 'djinn-varashta' });
  const shape = (s) => T.buildGearQuery(ring, { weights, statIndex: ix, ...s }).body.query.stats.map((g) => `${g.type}:${g.filters.length}:${g.filters.every((f) => f.id.startsWith('explicit.')) ? 'explicit' : 'mixed'}`).join(' ');
  assert.deepStrictEqual(T.GEAR_SEARCH_SIZES.map(shape), ['weight:24:mixed count:10:mixed', 'weight:12:explicit count:5:explicit', 'weight:10:explicit', 'weight:6:explicit', 'count:5:explicit']);
});

test('gear search sizes: with no key stats, the smallest counts the heaviest stats (signed out, any weight group is refused)', () => {
  const texts = ['Minions deal #% increased Damage', '# to maximum Energy Shield', '# to maximum Life', '# to maximum Mana', '#% to Fire Resistance', '#% to Cold Resistance', '#% to Lightning Resistance', '# to Intelligence'];
  const ix = T.buildStatIndex({ result: ['explicit', 'implicit'].map((type) => ({ id: type, entries: texts.map((text, i) => ({ id: `${type}.s${i}`, text, type })) })) });
  const ring = parseItem('Item Class: Rings\nRarity: Rare\nPlague Circle\nIron Ring\n--------\nItem Level: 80\n--------\nMinions deal 27% increased Damage');
  const minor = gear.searchWeights('Ring', { build: 'djinn-varashta' }).map((w) => ({ ...w, imp: 1 }));
  const smallest = T.GEAR_SEARCH_SIZES[T.GEAR_SEARCH_SIZES.length - 1];
  const q = T.buildGearQuery(ring, { weights: minor, statIndex: ix, ...smallest });
  assert.strictEqual(q.countOnly, true);
  assert.deepStrictEqual(q.body.query.stats.map((g) => g.type), ['count'], 'no weight group left');
  const cf = q.body.query.stats[0].filters;
  assert.ok(cf.length >= 1 && cf.length <= 5);
  assert.ok(cf.every((f) => f.id.startsWith('explicit.') && f.value.min >= 1), 'each at a decent roll');
  assert.ok(q.body.query.stats[0].value.min >= 1 && q.body.query.stats[0].value.min <= cf.length);
  assert.deepStrictEqual(q.body.sort, { price: 'asc' });
});

test('the accepted search size is kept for a day, not for good (old plain numbers are ignored)', () => {
  const now = Date.UTC(2026, 11, 22);
  assert.strictEqual(T.startSize({ anon: 4 }, 'anon', 5, now), 0);
  const saved = T.rememberSize({ signed: { size: 1, at: now } }, 'anon', 3, now);
  assert.strictEqual(T.startSize(saved, 'anon', 5, now + 3600e3), 3);
  assert.strictEqual(T.startSize(saved, 'anon', 5, now + 25 * 3600e3), 0);
  assert.strictEqual(T.startSize(saved, 'anon', 2, now), 1, 'never past the last size');
  assert.strictEqual(saved.signed.size, 1);
  assert.strictEqual(T.startSize(null, 'anon', 5, now), 0);
});

// Find upgrades with a trade site that refuses the search for the build at every size
test('Find upgrades: a refused build search falls back to "same stats or better", and says so', async () => {
  const Module = require('module');
  const load = Module._load; const handlers = {};
  Module._load = function (req, ...rest) { return req === 'electron' ? { ipcMain: { handle: (n, fn) => { handlers[n] = fn; }, on() {} } } : load.call(this, req, ...rest); };
  const texts = ['# to maximum Life', '#% to Fire Resistance', '#% to Cold Resistance', 'Minions deal #% increased Damage'];
  const index = T.buildStatIndex({ result: [{ id: 'explicit', entries: texts.map((text, i) => ({ id: `explicit.s${i}`, text, type: 'explicit' })) }] });
  const ring = parseItem('Item Class: Rings\nRarity: Rare\nPlague Circle\nIron Ring\n--------\nItem Level: 80\n--------\nMinions deal 27% increased Damage\n+40 to maximum Life\n+30% to Fire Resistance\n+30% to Cold Resistance');
  const labels = []; let opened = null; const settings = { autoRate: false };
  const C = {
    inGame: (fn) => fn, tg: () => 'poe2', sameGame: () => true, log() {}, signedIn: async () => false, pickLeague: () => 'Standard', ignoreRules: () => [],
    store: { settings, equipped: { 'Ring 1': ring } }, resolveItem: () => ring, resolveSlotOf: () => 'Ring 1', loadTradeData: async () => ({ index, filters: null }),
    pobOn: () => false, gearScoreOn: () => true, gearOpts: () => ({ build: 'djinn-varashta' }), resNeedFor: () => null, gearOf: () => ({ score: 50 }), searchKey: () => 'k',
    setGameSetting: (k, v) => { settings[k] = v; },
    runSearch: async (_l, body, label) => { labels.push(label.split(' ')[0]); return /^gear/.test(label) ? { ok: false, tooComplex: true, error: 'x' } : { ok: true, total: 3, ids: ['a'], body }; },
    openIfAny: async (r, ctx) => { opened = ctx; return r; },
  };
  try {
    delete require.cache[require.resolve('../src/features/budget')];
    require('../src/features/budget')(C);
  } finally { Module._load = load; }
  const r = await handlers['trade:quick'](null, 'Ring', 'upgrade');
  assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(r.mode, 'similar');
  assert.deepStrictEqual(labels, ['gear', 'gear', 'gear', 'gear', 'gear', 'similar']);
  assert.match(opened.note, /refused the search for your build/);
  assert.strictEqual(settings.gearSearchSize.anon.size, 4);
});
