'use strict';

const test = require('node:test');
const assert = require('node:assert');
const zlib = require('zlib');
const P = require('../src/core/pob');
const { parseItem } = require('../src/core/parser');

const XML = `<?xml version="1.0" encoding="UTF-8"?>
<PathOfBuilding2>
  <Build level="92" className="Sorceress" ascendClassName="Disciple of Varashta">
    <PlayerStat stat="FireResist" value="75"/>
    <PlayerStat stat="FireResistOverCap" value="18"/>
    <PlayerStat stat="ColdResist" value="62"/>
    <PlayerStat stat="LightningResist" value="75"/>
    <PlayerStat stat="LightningResistOverCap" value="4"/>
    <PlayerStat stat="ChaosResist" value="-10"/>
  </Build>
  <Tree><Spec><Sockets><Socket nodeId="1" itemId="0"/><Socket nodeId="2" itemId="4"/></Sockets></Spec></Tree>
  <Items activeItemSet="2">
    <Item id="1">Rarity: RARE
Doom Vise
Sorcerer Gloves
Unique ID: abc
Item Level: 81
Quality: 20
Sockets: S S
LevelReq: 65
Implicits: 0
{tags:resistance}+39% to Lightning Resistance
{crafted}{range:0.5}+33 to maximum Life
{rune}+12% to Cold Resistance
75% increased Energy Shield</Item>
    <Item id="2">Rarity: UNIQUE
Mageblood
Utility Belt
Implicits: 1
+20 to Strength
Has 3 Charm Slots</Item>
    <Item id="3">Rarity: RARE
Victory Star
Omen Sceptre
Item Level: 82
Implicits: 0
+4 to Level of all Minion Skills
Allies in your Presence deal 81% increased Damage</Item>
    <Item id="4">Rarity: RARE
Grim Hope
Sapphire
Implicits: 0
Minions deal 12% increased Damage</Item>
    <ItemSet id="1"><Slot name="Gloves" itemId="0"/></ItemSet>
    <ItemSet id="2">
      <Slot name="Gloves" itemId="1"/>
      <Slot name="Belt" itemId="2"/>
      <Slot name="Weapon 1" itemId="3"/>
      <Slot name="Helmet" itemId="0"/>
    </ItemSet>
  </Items>
</PathOfBuilding2>`;

const code = zlib.deflateSync(Buffer.from(XML)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_');

test('decodes a PoB code and reads the active item set', () => {
  const xml = P.decodeCode(code);
  const r = P.parsePob(xml);
  assert.deepEqual(Object.keys(r.items).sort(), ['Belt', 'Gloves', 'Jewel 1', 'Weapon']);
  assert.deepEqual(r.resists, { fire: 93, cold: 62, lightning: 79, chaos: -10 });
  assert.equal(r.character.ascendancy, 'Disciple of Varashta');
  const gloves = parseItem(r.items.Gloves);
  assert.equal(gloves.slot, 'Gloves');
  assert.equal(gloves.name, 'Doom Vise');
  assert.equal(gloves.itemLevel, 81);
  assert.equal(gloves.stats['# to maximum Life'], 33);
  assert.equal(gloves.lines.find((l) => /Life/.test(l.text)).tag, 'crafted');
  assert.equal(gloves.lines.find((l) => /Cold/.test(l.text)).tag, 'rune');
  const belt = parseItem(r.items.Belt);
  assert.equal(belt.rarity, 'Unique');
  assert.equal(belt.lines.find((l) => /Strength/.test(l.text)).tag, 'implicit');
  const wpn = parseItem(r.items.Weapon);
  assert.equal(wpn.itemClass, 'Sceptres');
  assert.equal(wpn.stats['# to Level of all Minion Skills'], 4);
  assert.equal(parseItem(r.items['Jewel 1']).slot, 'Jewel');
  assert.equal(r.missingBase, 2); // gloves + weapon have no base values in PoB text
});

test('item sets keep the titles Path of Building saved', () => {
  const sets = P.parseItemSets(P.decodeCode(code));
  assert.equal(sets.length, 2);
  assert.equal(sets[0].id, '1');
  assert.equal(sets[1].id, '2');
  assert.ok(!sets[0].items.Gloves);
  assert.equal(parseItem(sets[1].items.Gloves).name, 'Doom Vise');
});

test('raw XML and pobb.in links', () => {
  assert.equal(Object.keys(P.parsePob(P.decodeCode(XML)).items).length, 4);
  assert.equal(P.pobbinRawUrl('https://pobb.in/AbC_12-x'), 'https://pobb.in/AbC_12-x/raw');
  assert.equal(P.pobbinRawUrl('https://pobb.in/u/someone/AbC'), 'https://pobb.in/AbC/raw');
  assert.equal(P.pobbinRawUrl('eNrtxyz'), null);
  assert.throws(() => P.decodeCode('not a code!!'));
});

test('a crafted item-set id can\'t hang the import, and a zip bomb is refused', () => {
  const P = require('../src/core/pob');
  const zlib = require('zlib');
  const evil = '<PathOfBuilding2><Build level="1"/><Items activeItemSet="(.*)*(.*)*(.*)*(.*)*Z"><ItemSet id="1">' + 'a'.repeat(40) + '</ItemSet></Items></PathOfBuilding2>';
  const t = Date.now();
  try { P.parsePob(evil); } catch (_) { /* may refuse, must not hang */ }
  assert.ok(Date.now() - t < 1000, 'took ' + (Date.now() - t) + ' ms');
  const bomb = zlib.deflateSync(Buffer.alloc(25 * 1024 * 1024, 32)).toString('base64');
  assert.throws(() => P.decodeCode(bomb), /too big/);
});

test('PoB rune lines survive import, including the Rune: names Path of Building writes', () => {
  const raw = [
    'Rarity: RARE', 'Doom Vise', 'Sorcerer Gloves', 'Item Level: 81', 'Quality: 20',
    'Sockets: S S', 'Rune: Lesser Iron Rune', 'Rune: Lesser Glacial Rune', 'LevelReq: 65',
    'Implicits: 2', '{rune}+12% to Cold Resistance', '{rune}Bonded: +8% to Fire Resistance',
    '+39% to Lightning Resistance', '+33 to maximum Life',
  ].join('\n');
  const text = P.convertItem(raw, 'Gloves', 'poe2').text;
  const gloves = parseItem(text);
  assert.equal(gloves.stats['#% to Cold Resistance'], 12);
  assert.equal(gloves.stats['#% to Fire Resistance'], undefined);
  assert.equal(gloves.bondedStats['#% to Fire Resistance'], 8);
  assert.equal(gloves.lines.find((l) => /Cold/.test(l.text)).tag, 'rune');
  assert.equal(gloves.lines.find((l) => /Fire/.test(l.text)).tag, 'rune');
  assert.match(text, /Sockets: S S/);
  assert.match(text, /Quality: 20/);
  assert.match(text, /Rune: Lesser Iron Rune/);
  assert.match(text, /Bonded: \+8% to Fire Resistance/);
  const { setBonded } = require('../src/core/parser');
  setBonded(true);
  assert.equal(parseItem(text).stats['#% to Fire Resistance'], 8);
  setBonded(false);
});

test('a disabled Path of Building mod is left out of the import', () => {
  const text = P.convertItem('Rarity: RARE\nDoom Vise\nSorcerer Gloves\nImplicits: 0\n{disabled}+12% to Cold Resistance\n+39% to Lightning Resistance', 'Gloves', 'poe2').text;
  assert.doesNotMatch(text, /Cold Resistance/);
  assert.match(text, /Lightning Resistance/);
});

test('a versioned unique keeps only the selected version', () => {
  const raw = ['Rarity: UNIQUE', 'Seeing Stars', 'Marching Mace', 'Version: Pre 0.1.1', 'Version: Pre 0.4.0', 'Version: Pre 1.0.0', 'Version: Current', 'Selected Version: 4', 'Implicits: 1', '{version:4}23% Surpassing chance for Empowered Slams to cause an Aftershock', '{version:1}Adds 11 to 20 Cold Damage', '{version:2}Adds 14 to 24 Cold Damage', '{version:3,4}Adds 28 to 41 Cold Damage'].join('\n');
  const text = P.convertItem(raw, 'Weapon', 'poe2').text;
  const it = parseItem(text);
  assert.equal(it.stats['Adds # to # Cold Damage'], 34.5);
  assert.doesNotMatch(text, /Adds 11 to 20|Adds 14 to 24|Version:/);
});

test('a grouped unique keeps the variant chosen in each group', () => {
  const BP = require('../src/core/buildplanner');
  const xml = BP.toPob({ passives: [1], skills: [], ascendancy: 'Witch1', inventory_slots: [{ inventory_id: 'Weapon1', unique_name: 'The Unborn Lich' }] }).xml;
  const raw = xml.match(/<Item id="1">([\s\S]*?)<\/Item>/)[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const text = P.convertItem(raw, 'Weapon', 'poe2').text;
  assert.match(text, /His Foul Emergence/);
  assert.doesNotMatch(text, /His Grave Command|His Scattering Calamity|Selected Variant: 28/);
  assert.match(text, /increased Chaos Damage/);
  assert.match(text, /Block chance/);
  assert.match(text, /Archon Buff/);
});

test('a unique with variants keeps only the selected variant', () => {
  const { convertItem } = require('../src/core/pob');
  const raw = 'Rarity: UNIQUE\nKaom\'s Heart\nGlorious Plate\nVariant: Pre 3.0.0\nVariant: Current\nSelected Variant: 2\nImplicits: 0\n{variant:1}+20% to Fire Resistance\n{variant:2}+500 to maximum Life\n{variant:1}+(800-1000) to maximum Life';
  const t = convertItem(raw, 'Body Armour').text;
  assert.match(t, /\+500 to maximum Life/);
  assert.doesNotMatch(t, /Fire Resistance|900/);
  // no "Selected Variant": PoB uses the last one
  assert.match(convertItem('Rarity: RARE\n^xEECCFFEndgame Helm^8\nVile Robe\nItem Level: 80\nImplicits: 0\n+10 to maximum Life', 'Body Armour').text, /\nEndgame Helm\nVile Robe\n/);
  assert.doesNotMatch(convertItem(raw.replace('Selected Variant: 2\n', ''), 'Body Armour').text, /Fire Resistance/);
});

test('keepCopy: an item saved from the game stays when the build has not changed in that slot', () => {
  const before = { Helmet: 'Rarity: RARE\nOld Cap', Gloves: 'Rarity: RARE\nOld Paw' };
  const now = { Helmet: 'Rarity: RARE\nOld Cap', Gloves: 'Rarity: RARE\nNew Paw' };
  const mine = { name: 'Fresh Cap' };
  assert.strictEqual(P.keepCopy(mine, before, now, 'Helmet'), true); // same in both imports: mine is newer
  assert.strictEqual(P.keepCopy(mine, before, now, 'Gloves'), false); // changed in Path of Building
  assert.strictEqual(P.keepCopy({ name: 'Old Cap', fromPob: true }, before, now, 'Helmet'), false);
  assert.strictEqual(P.keepCopy({ name: 'Guide Cap', fromGuide: true }, before, now, 'Helmet'), false);
  assert.strictEqual(P.keepCopy(mine, null, now, 'Helmet'), false); // no earlier import: the build wins
  assert.strictEqual(P.keepCopy(mine, before, now, 'Boots'), false); // nothing there before
  assert.strictEqual(P.keepCopy(null, before, now, 'Helmet'), false);
});
