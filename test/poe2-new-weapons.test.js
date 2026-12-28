'use strict';
// PoE2 1.0 weapons: the Duelist's one and two hand swords, the Shadow's daggers and traps. Every one
// of them should be read as a weapon, go in the right slot and be searched on the trade site in its
// own category.
const test = require('node:test');
const assert = require('node:assert');
const { parseItem } = require('../src/core/parser');
const { slotForClass, isTwoHanded } = require('../src/core/slots');
const trade = require('../src/core/trade');
const { localFor } = require('../src/core/trade/stats');
const { itemClassFor } = require('../src/core/pob');
const { BASES, newWeaponClass } = require('../src/core/poe2bases');
const { fitProfile } = require('../src/core/gearscore');
const ninja = require('../src/core/ninja');

const TRAP = `Item Class: Traps
Rarity: Rare
Grim Snare
Clamping Trap
--------
Trap
Physical Damage: 18-33 (augmented)
Critical Hit Chance: 10.00%
Attacks per Second: 1.87 (augmented)
--------
Requires: Level 11, 14 Dex, 14 Int
--------
Item Level: 20
--------
Grants Skill: Shrapnel Trap
Physical Damage is Pinning (implicit)
--------
62% increased Physical Damage
10% increased Attack Speed
+12 to Dexterity`;

const CLASSES = { 'One Hand Swords': false, 'Two Hand Swords': true, Daggers: false, Traps: true };

test('new weapons: every class is a weapon, with the right hands', () => {
  for (const [cls, two] of Object.entries(CLASSES)) {
    assert.strictEqual(slotForClass(cls), 'Weapon', cls);
    assert.strictEqual(isTwoHanded(cls), two, cls);
  }
});

test('new weapons: a copied trap is a two-handed weapon and its type line is not a mod', () => {
  const it = parseItem(TRAP);
  assert.strictEqual(it.itemClass, 'Traps');
  assert.strictEqual(it.slot, 'Weapon');
  assert.strictEqual(it.twoHanded, true);
  assert.strictEqual(it.baseType, 'Clamping Trap');
  assert.ok(!Object.keys(it.stats).some((k) => /^Trap$/i.test(k)), Object.keys(it.stats).join(', '));
  assert.ok('#% increased Physical Damage' in it.stats);
});

test('new weapons: trade categories, from the site and without it', () => {
  const fd = { result: [{ filters: [{ id: 'category', option: { options: [
    { id: 'weapon.onesword', text: 'One-Handed Sword' }, { id: 'weapon.twosword', text: 'Two-Handed Sword' },
    { id: 'weapon.dagger', text: 'Dagger' }, { id: 'weapon.trap', text: 'Trap' },
  ] } }] }] };
  const want = { 'One Hand Swords': 'weapon.onesword', 'Two Hand Swords': 'weapon.twosword', Daggers: 'weapon.dagger', Traps: 'weapon.trap' };
  for (const [cls, id] of Object.entries(want)) {
    assert.strictEqual(trade.categoryFor(cls, fd), id, cls);
    assert.strictEqual(trade.categoryFor(cls, null), id, `${cls} (fallback)`);
  }
});

test('new weapons: a trap price check searches traps, with its attack mods as local', () => {
  const q = trade.buildSimilarQuery(parseItem(TRAP), { statIndex: { all: [], byText: new Map() }, forPrice: true, status: 'any', level: 0 }).body.query;
  assert.strictEqual(q.filters.type_filters.filters.category.option, 'weapon.trap');
  assert.strictEqual(localFor('#% increased Attack Speed', 'Traps', true), true);
  assert.strictEqual(localFor('#% increased Physical Damage', 'Daggers', true), true);
});

test('new weapons: every 1.0 base imported from a build gets its class', () => {
  for (const [cls, names] of Object.entries(BASES)) {
    for (const n of names) {
      assert.strictEqual(newWeaponClass(n), cls, n);
      assert.strictEqual(itemClassFor('Weapon 1', n), cls, n);
    }
  }
  // names that don't say what they are
  assert.strictEqual(itemClassFor('Weapon 1', 'Cinquedea'), 'Daggers');
  assert.strictEqual(itemClassFor('Weapon 1', 'Montante'), 'Two Hand Swords');
  assert.strictEqual(itemClassFor('Weapon 1', 'Kopis'), 'One Hand Swords');
  assert.strictEqual(itemClassFor('Weapon 1', 'Jaw Trap'), 'Traps');
  // 1.0.1 Verisium upgrades: names that do not say dagger or sword
  assert.strictEqual(itemClassFor('Weapon 1', 'Runeforged Glass Shank'), 'Daggers');
  assert.strictEqual(itemClassFor('Weapon 1', 'Runeforged Crone Knife'), 'Daggers');
  assert.strictEqual(itemClassFor('Weapon 1', 'Runeforged Shortsword'), 'One Hand Swords');
  assert.strictEqual(itemClassFor('Weapon 1', 'Runeforged Sanctuary Sword'), 'One Hand Swords');
  assert.strictEqual(itemClassFor('Weapon 1', 'Runeforged Bloodletting Dagger'), 'Daggers');
  assert.strictEqual(itemClassFor('Weapon 1', 'Smithing Hammer'), 'One Hand Maces');
  assert.strictEqual(itemClassFor('Weapon 1', 'Light Halberd'), 'Two Hand Axes');
  assert.strictEqual(itemClassFor('Weapon 1', 'Splitting Greataxe'), 'Two Hand Axes');
  assert.strictEqual(itemClassFor('Weapon 1', 'Trarthan Cannon'), 'Crossbows');
  assert.strictEqual(itemClassFor('Weapon 1', 'Aberrant Sledge'), 'Two Hand Maces');
});

test('new weapons: trap builds get the ranged gear score, and poe.ninja knows them as weapons', () => {
  assert.strictEqual(fitProfile({ kind: { attack: true }, weapon: 'Trap' }), 'ranged/life');
  assert.strictEqual(fitProfile({ kind: { attack: true }, weapon: 'Dagger' }), 'melee/life');
  const types = ninja.typesFor({ itemClass: 'Traps', rarity: 'Unique' }, 'poe2');
  const bow = ninja.typesFor({ itemClass: 'Bows', rarity: 'Unique' }, 'poe2');
  assert.deepStrictEqual(types, bow);
});
