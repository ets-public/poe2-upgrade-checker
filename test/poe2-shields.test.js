'use strict';
// PoE2 1.0 split the item class "Shields" into Tower Shields, Crest Shields and Targes (issue #49)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { parseItem } = require('../src/core/parser');
const { itemClassFor, keepCopy } = require('../src/core/pob');
const { slotForClass } = require('../src/core/slots');
const { gameFromItemText } = require('../src/core/games');
const T = require('../src/core/trade');
const { Store } = require('../src/core/store');

const item = (cls, base) => `Item Class: ${cls}\nRarity: Rare\nDoom Ward\n${base}\n--------\nItem Level: 80\n--------\n+80 to maximum Life\n+30% to Cold Resistance`;
const CLASSES = { 'Tower Shields': 'Vaal Tower Shield', 'Crest Shields': 'Sigil Crest Shield', Targes: 'Golden Targe' };
const filters = (...opts) => ({ result: [{ filters: [{ id: 'category', option: { options: [{ id: null, text: 'Any' }, ...opts.map(([id, text]) => ({ id, text }))] } }] }] });

test('each new shield class is an offhand item of PoE2', () => {
  for (const [cls, base] of Object.entries(CLASSES)) {
    const it = parseItem(item(cls, base));
    assert.strictEqual(it.slot, 'Offhand', cls);
    assert.strictEqual(slotForClass(cls), 'Offhand');
    assert.strictEqual(gameFromItemText(item(cls, base)), 'poe2');
  }
});

test('a build\'s shield gets the class its base belongs to; PoE1 still has one', () => {
  for (const [cls, base] of Object.entries(CLASSES)) assert.strictEqual(itemClassFor('Offhand', base, 'poe2'), cls);
  assert.strictEqual(itemClassFor('Offhand', 'Runemastered Glacial Fortress', 'poe2'), 'Tower Shields');
  assert.strictEqual(itemClassFor('Offhand', 'Golden Shield', 'poe2'), 'Tower Shields');
  assert.strictEqual(itemClassFor('Offhand', 'Venerable Defender', 'poe2'), 'Targes');
  assert.strictEqual(itemClassFor('Offhand', 'Iron Buckler', 'poe2'), 'Bucklers');
  assert.strictEqual(itemClassFor('Offhand', 'Ebony Tower Shield', 'poe1'), 'Shields');
});

test('trade category: the site\'s own class first, then shields, never one the site doesn\'t have', () => {
  const own = filters(['armour', 'Any Armour'], ['armour.targe', 'Targe'], ['armour.shield', 'Shield']);
  assert.strictEqual(T.categoryFor('Targes', own), 'armour.targe');
  assert.strictEqual(T.categoryFor('Tower Shields', own), 'armour');
  assert.strictEqual(T.categoryFor('Tower Shields', null), 'armour.towershield');
  assert.strictEqual(T.categoryFor('Tower Shields', filters(['armour.towershield', 'Tower Shield'], ['armour.shield', 'Any Shield'])), 'armour.towershield');
  assert.strictEqual(T.categoryFor('Precursor Tablets', null), 'map.tablet');
  assert.strictEqual(T.categoryFor('Tablet', null), 'map.tablet');
  assert.strictEqual(T.categoryFor('Crest Shields', filters(['armour', 'Any Armour'])), 'armour');
  assert.strictEqual(T.categoryFor('Traps', filters(['armour', 'Any Armour'])), null);
});

test('a shield saved before 1.0 moves to its new class, in PoE2 only', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shields-'));
  const eq = (base) => ({ Offhand: { itemClass: 'Shields', baseType: base, raw: item('Shields', base), stats: {}, lines: [] } });
  const a = new Store(dir);
  a.data.profiles = { p2: { name: 'a', game: 'poe2' }, p1: { name: 'b', game: 'poe1', equipped: eq('Ebony Tower Shield') }, q2: { name: 'c', game: 'poe2', equipped: eq('Golden Targe') } };
  a.data.activeProfile = 'p2'; a.data.equipped = eq('Vaal Tower Shield');
  a.save();
  const b = new Store(dir);
  assert.strictEqual(b.equipped.Offhand.itemClass, 'Tower Shields');
  assert.match(b.equipped.Offhand.raw, /^Item Class: Tower Shields\n/);
  assert.strictEqual(b.data.profiles.q2.equipped.Offhand.itemClass, 'Targes');
  assert.strictEqual(b.data.profiles.p1.equipped.Offhand.itemClass, 'Shields');
});

test('a linked build read again keeps your own shield when only the class name changed', () => {
  const cur = { itemClass: 'Tower Shields' };
  assert.strictEqual(keepCopy(cur, { Offhand: item('Shields', 'Vaal Tower Shield') }, { Offhand: item('Tower Shields', 'Vaal Tower Shield') }, 'Offhand'), true);
  assert.strictEqual(keepCopy(cur, { Offhand: item('Shields', 'Vaal Tower Shield') }, { Offhand: item('Targes', 'Golden Targe') }, 'Offhand'), false);
});
