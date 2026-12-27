'use strict';
// Dual wielding (a player with two daggers, on Discord): a one-handed weapon can be saved as your
// offhand, and while you hold two weapons a new one is compared with the weaker of them.
const test = require('node:test');
const assert = require('node:assert');
const { parseItem } = require('../src/core/parser');
const { slotChoices, offhandWeapon, dualWielding } = require('../src/core/slots');
const { compare } = require('../src/core/scorer');
const { slotToSave } = require('../src/core/equipmatch');
const { SLOT_GROUPS } = require('../src/core/slots');

const weapon = (cls, name, base, mods) => parseItem(`Item Class: ${cls}\nRarity: Rare\n${name}\n${base}\n--------\nItem Level: 70\n--------\n${mods.join('\n')}`);
const W = { '#% increased Physical Damage': 1 };
const dagger = (name, pct) => weapon('Daggers', name, 'Simple Dagger', [`${pct}% increased Physical Damage`]);

test('a one-handed weapon can be set as your offhand; bows and shields cannot', () => {
  assert.deepStrictEqual(slotChoices(dagger('A', 50)), ['Weapon', 'Offhand', 'Weapon 2', 'Offhand 2']);
  assert.ok(offhandWeapon(weapon('One Hand Swords', 'S', 'Shortsword', ['10% increased Physical Damage'])));
  assert.ok(offhandWeapon(weapon('Wands', 'W', 'Withered Wand', ['10% increased Spell Damage'])));
  assert.ok(!offhandWeapon(weapon('Bows', 'B', 'Crude Bow', ['10% increased Physical Damage'])));
  assert.ok(!offhandWeapon(weapon('Two Hand Swords', 'T', 'Greatsword', ['10% increased Physical Damage'])));
  assert.ok(!offhandWeapon(weapon('Traps', 'T', 'Clamping Trap', ['10% increased Physical Damage'])));
  assert.deepStrictEqual(slotChoices(weapon('Bows', 'B', 'Crude Bow', ['10% increased Physical Damage'])), ['Weapon', 'Weapon 2']);
  assert.deepStrictEqual(slotChoices(weapon('Two Hand Swords', 'T', 'Greatsword', ['10% increased Physical Damage'])), ['Weapon', 'Offhand', 'Weapon 2', 'Offhand 2']);
  assert.deepStrictEqual(slotChoices(weapon('Foci', 'F', 'Twig Focus', ['+10 to maximum Energy Shield'])), ['Offhand', 'Offhand 2']);
});

test('dual wielding: a new dagger is compared with the weaker of your two', () => {
  const eq = { Weapon: dagger('Main', 80), Offhand: dagger('Off', 20) };
  assert.ok(dualWielding(eq));
  const r = compare(dagger('New', 50), eq, W);
  assert.strictEqual(r.targetSlot, 'Offhand');
  assert.strictEqual(r.verdict, 'upgrade');
  assert.ok(r.notes.some((n) => /Dual wielding/.test(n)));
  // the one in your offhand is recognised as equipped
  assert.ok(compare(dagger('Off', 20), eq, W).isEquipped);
});

test('one weapon and a shield: a dagger is still compared with your weapon only', () => {
  const eq = { Weapon: dagger('Main', 80), Offhand: parseItem('Item Class: Bucklers\nRarity: Rare\nGuard\nWooden Buckler\n--------\nItem Level: 70\n--------\n+20 to maximum Life') };
  assert.ok(!dualWielding(eq));
  assert.strictEqual(compare(dagger('New', 50), eq, W).targetSlot, 'Weapon');
});

test('the save-as-equipped key asks which hand while dual wielding', () => {
  const eq = { Weapon: dagger('Main', 80), Offhand: dagger('Off', 20) };
  assert.strictEqual(slotToSave(eq, dagger('New', 50), SLOT_GROUPS), null);
  assert.strictEqual(slotToSave({ Weapon: dagger('Main', 80) }, dagger('New', 50), SLOT_GROUPS), 'Offhand');
});
