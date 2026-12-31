'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { parseItem } = require('../src/core/parser');
const { weaponDps } = require('../src/core/weapondps');

// a trade-site listing (Instant Buyout, Conquerors of Wraeclast, 2026-12-17)
const DAGGER = [
  'Item Class: Daggers', 'Rarity: Rare', 'Sorrow Sever', 'Crescent Dagger', '--------',
  'Quality: +7% (augmented)', 'Physical Damage: 40-90 (augmented)', 'Elemental Damage: 66-121 (augmented), 47-74 (augmented)',
  'Critical Hit Chance: 15.00%', 'Attacks per Second: 1.80', '--------', 'Item Level: 79', '--------',
  '69% increased Physical Damage', 'Adds 66 to 121 Fire Damage', '30% reduced Attribute Requirements',
  'Gain 64 Life per enemy killed', 'Adds 47 to 74 Cold Damage', '',
].join('\n');

test('weapon dps: physical, elemental and total as the trade site counts them', () => {
  const d = weaponDps(parseItem(DAGGER));
  assert.strictEqual(d.phys, 117); // (40+90)/2 * 1.8
  assert.strictEqual(d.ele, 277.2); // ((66+121)/2 + (47+74)/2) * 1.8
  assert.strictEqual(d.total, 394.2);
  assert.strictEqual(d.aps, 1.8);
  assert.strictEqual(d.crit, 15);
  assert.strictEqual(d.quality, 7);
});

test('weapon dps: at 20% quality matches the PoE2 trade site (pdps 131.4, dps 408.6 for this listing)', () => {
  const d = weaponDps(parseItem(DAGGER));
  // 117 * 1.2 / 1.07: the local 69% increased physical damage doesn't change it
  assert.deepStrictEqual(d.q20, { phys: 131.2, total: 408.4 });
});

test('weapon dps: in PoE1 quality adds to the local increased physical damage', () => {
  const d = weaponDps(parseItem(DAGGER), 'poe1');
  // 117 * (100 + 69 + 20) / (100 + 69 + 7)
  assert.deepStrictEqual(d.q20, { phys: 125.6, total: 402.8 });
});

test('weapon dps: no 20% quality line on a corrupted weapon or one already at 20%', () => {
  assert.strictEqual(weaponDps(parseItem(DAGGER.replace(/\n$/, '\n--------\nCorrupted\n'))).q20, null);
  assert.strictEqual(weaponDps(parseItem(DAGGER.replace('Quality: +7%', 'Quality: +20%'))).q20, null);
});

test('weapon dps: not a weapon -> null', () => {
  const ring = 'Item Class: Rings\nRarity: Rare\nGale Loop\nRuby Ring\n--------\nItem Level: 80\n--------\n+30% to Fire Resistance\n';
  assert.strictEqual(weaponDps(parseItem(ring)), null);
  assert.strictEqual(weaponDps(null), null);
});
