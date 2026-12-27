'use strict';

const test = require('node:test');
const assert = require('node:assert');
const trade = require('../src/core/trade');
const musthave = require('../src/core/musthave');

const idx = trade.buildStatIndex({ result: [{ id: 'explicit', entries: [
  { id: 'explicit.stat_bleed', text: 'Inflicts Bleeding on Hit', type: 'explicit' },
  { id: 'explicit.stat_life', text: '# to maximum Life', type: 'explicit' },
] }] });

test('must-have is kept per slot group, and an off-hand weapon uses the weapon list', () => {
  assert.strictEqual(musthave.slotKey({ slot: 'Ring 2' }), 'Ring');
  assert.strictEqual(musthave.slotKey({ slot: 'Jewel 3' }), 'Jewel');
  assert.strictEqual(musthave.slotKey({ slot: 'Offhand', itemClass: 'Daggers' }), 'Weapon');
  assert.strictEqual(musthave.slotKey({ slot: 'Offhand', itemClass: 'Shields' }), 'Offhand');
  const map = musthave.cleanMustHave({
    Weapon: [{ key: 'Inflicts Bleeding on Hit', min: '' }, { key: 'Inflicts Bleeding on Hit' }, { key: '' }],
    junk: 'no',
  });
  assert.deepStrictEqual(map, { Weapon: [{ key: 'Inflicts Bleeding on Hit', min: null }] });
  assert.deepStrictEqual(musthave.forItem(map, { slot: 'Offhand', itemClass: 'Daggers' }), map.Weapon);
  assert.deepStrictEqual(musthave.forItem(map, { slot: 'Ring 1' }), []);
});

test('must-have is an AND filter on the build search, and an unknown stat fails the search', () => {
  const body = { query: { stats: [{ type: 'weight', filters: [{ id: 'explicit.stat_life', value: { weight: 1 } }] }], filters: {} } };
  const ok = musthave.requireOn(body, { Weapon: [{ key: 'Inflicts Bleeding on Hit', min: null }] }, { slot: 'Weapon', itemClass: 'Daggers' }, 'Weapon', { statIndex: idx });
  assert.strictEqual(ok.error, undefined);
  assert.match(ok.note, /Inflicts Bleeding on Hit/);
  const and = body.query.stats.find((g) => g.type === 'and');
  assert.deepStrictEqual(and.filters.map((f) => f.id), ['explicit.stat_bleed']);
  assert.deepStrictEqual(body.mustHaveIds, ['explicit.stat_bleed']);
  assert.strictEqual(body.query.stats[0].type, 'weight', 'the build weights stay');

  const bad = { query: { stats: [], filters: {} } };
  const miss = musthave.requireOn(bad, { Weapon: [{ key: 'Not a real stat', min: null }] }, { slot: 'Weapon' }, 'Weapon', { statIndex: idx });
  assert.match(miss.error, /Not a real stat/);
  assert.strictEqual(bad.query.stats.length, 0);
});

test('a required minimum is sent, and a reduced stat turns the range round', () => {
  const reduced = trade.buildStatIndex({ result: [{ id: 'explicit', entries: [
    { id: 'explicit.stat_red', text: '#% reduced Mana Cost of Skills', type: 'explicit' },
  ] }] });
  const body = { query: { stats: [], filters: {} } };
  const r = musthave.requireOn(body, { Helmet: [{ key: '#% increased Mana Cost of Skills', min: -10 }] }, { slot: 'Helmet' }, 'Helmet', { statIndex: reduced });
  assert.ok(!r.error);
  const f = body.query.stats[0].filters[0];
  assert.strictEqual(f.id, 'explicit.stat_red');
  assert.strictEqual(f.value.max, 10);
  assert.strictEqual(f.value.min, undefined);
});
