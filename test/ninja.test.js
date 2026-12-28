'use strict';

// poe.ninja prices for things that aren't judged as gear
const test = require('node:test');
const assert = require('node:assert');
const N = require('../src/core/ninja');
const { parseItem } = require('../src/core/parser');

const EX2 = { core: { primary: 'divine', secondary: 'chaos', rates: { exalted: 400, chaos: 30 }, items: [{ id: 'divine', name: 'Divine Orb' }] },
  items: [{ id: 'gcp', name: "Gemcutter's Prism", category: 'Currency' }, { id: 'exalted', name: 'Exalted Orb', category: 'Currency' }],
  lines: [{ id: 'divine', primaryValue: 1, sparkline: { totalChange: 3.2 } }, { id: 'gcp', primaryValue: 0.0025, sparkline: { totalChange: -12.5 } }, { id: 'exalted', primaryValue: 0.0025 }] };

test('ninja: PoE2 prices Forgemarks and Bloodmarks from the current league', () => {
  assert.ok(N.EXCHANGE_TYPES.poe2.includes('Forgemarks'));
  const vial = parseItem('Item Class: Stackable Currency\nRarity: Currency\nBloodvial of Eldra\n--------\nStack Size: 2/20\n--------\nApplies a Bloodmark');
  assert.deepStrictEqual(N.typesFor(vial, 'poe2'), { exchange: true, items: [] });
  const ans = { core: { primary: 'exalted', rates: { divine: 0.01 }, items: [{ id: 'bloodvial-of-eldra', name: 'Bloodvial of Eldra', category: 'Forgemarks' }] },
    lines: [{ id: 'bloodvial-of-eldra', primaryValue: 200 }] };
  const p = N.priceOf(vial, { exchange: [ans] }, 'poe2');
  assert.strictEqual(p.each, 200);
  assert.strictEqual(p.total, 400);
  const hide = parseItem('Item Class: Stackable Currency\nRarity: Currency\nScarlet Hide\n--------\nStack Size: 3/20\n--------\nApplies a Forgemark');
  const hideAns = { core: { primary: 'exalted', rates: { divine: 0.01 }, items: [{ id: 'scarlet-hide', name: 'Scarlet Hide', category: 'Forgemarks' }] },
    lines: [{ id: 'scarlet-hide', primaryValue: 12 }] };
  assert.strictEqual(N.priceOf(hide, { exchange: [hideAns] }, 'poe2').total, 36);
});

test('ninja: the proxy comes first, then poe.ninja', () => {
  const u = N.exchangeUrls('Rise of the Abyssal', 'Currency', 'poe2');
  assert.strictEqual(u[0], 'https://poe2upgrade.com/ninja/poe2/exchange/current/overview?league=Rise%20of%20the%20Abyssal&type=Currency');
  assert.strictEqual(u[1], 'https://poe.ninja/poe2/api/economy/exchange/current/overview?league=Rise%20of%20the%20Abyssal&type=Currency');
  assert.ok(N.itemUrls('Allflame', 'SkillGem', 'poe1')[1].startsWith('https://poe.ninja/poe1/api/economy/stash/current/item/overview?league=Allflame&type=SkillGem'));
});

test('ninja: a stack of PoE2 currency, in exalts and divines', () => {
  const it = parseItem("Item Class: Stackable Currency\nRarity: Currency\nGemcutter's Prism\n--------\nStack Size: 12/20\n--------\nImproves the quality of a gem");
  assert.deepStrictEqual(N.typesFor(it, 'poe2'), { exchange: true, items: [] });
  const p = N.priceOf(it, { exchange: [EX2] }, 'poe2');
  assert.strictEqual(p.each, 1); // 0.0025 div * 400 ex
  assert.strictEqual(p.total, 12);
  assert.strictEqual(p.unit, 'ex');
  assert.strictEqual(p.change, -12.5);
  assert.strictEqual(N.priceOf(parseItem('Item Class: Stackable Currency\nRarity: Currency\nDivine Orb\n--------\nStack Size: 2/20'), { exchange: [EX2] }, 'poe2').totalDiv, 2);
});

test('ninja: PoE1 gems by level, quality and corruption; maps by tier; uniques by links', () => {
  const gems = { lines: [
    { name: 'Fireball', gemLevel: 20, gemQuality: 20, corrupted: false, chaosValue: 5, divineValue: 0.03, listingCount: 50 },
    { name: 'Fireball', gemLevel: 21, gemQuality: 20, corrupted: true, chaosValue: 90, divineValue: 0.5, listingCount: 20 },
    { name: 'Fireball', gemLevel: 20, gemQuality: 20, corrupted: true, chaosValue: 3, listingCount: 30 },
    { name: 'Fireball', gemLevel: 1, gemQuality: 0, corrupted: false, chaosValue: 1, listingCount: 300 },
  ] };
  const g = parseItem('Item Class: Skill Gems\nRarity: Gem\nFireball\n--------\nSpell, Projectile\nLevel: 21 (Max)\nQuality: +20% (augmented)\n--------\nCorrupted');
  assert.deepStrictEqual(N.typesFor(g, 'poe1').items, ['SkillGem', 'ImbuedGem']);
  assert.strictEqual(N.priceOf(g, { items: [gems] }, 'poe1').each, 90);
  const g2 = parseItem('Item Class: Skill Gems\nRarity: Gem\nFireball\n--------\nSpell\nLevel: 20\nQuality: +20% (augmented)');
  assert.strictEqual(N.priceOf(g2, { items: [gems] }, 'poe1').each, 5);
  const maps = { lines: [{ name: 'Cemetery Map', baseType: 'Cemetery Map', mapTier: 16, chaosValue: 2, listingCount: 99 }, { name: 'Cemetery Map', mapTier: 14, chaosValue: 1 }] };
  const m = parseItem('Item Class: Maps\nRarity: Rare\nForsaken Haunt\nCemetery Map\n--------\nMap Tier: 16\n--------\nItem Level: 83\n--------\nPlayers have -10% to all maximum Resistances');
  assert.deepStrictEqual(N.typesFor(m, 'poe1').items, ['Map']);
  assert.strictEqual(N.priceOf(m, { items: [maps] }, 'poe1').each, 2);
  const uniq = { lines: [{ name: 'Kaom\'s Heart', links: null, chaosValue: 400, divineValue: 2, listingCount: 40 }, { name: 'Kaom\'s Heart', links: 6, chaosValue: 1800, divineValue: 9, listingCount: 4 }] };
  const k = parseItem("Item Class: Body Armours\nRarity: Unique\nKaom's Heart\nGlorious Plate\n--------\nArmour: 553\n--------\nSockets: R-R-R-R-R-R\n--------\nItem Level: 80\n--------\n+500 to maximum Life");
  assert.deepStrictEqual(N.typesFor(k, 'poe1').items, ['UniqueArmour']);
  const pk = N.priceOf(k, { items: [uniq] }, 'poe1');
  assert.strictEqual(pk.eachDiv, 9); assert.strictEqual(pk.few, true);
  // magic and rare gear isn't priced from poe.ninja
  assert.deepStrictEqual(N.typesFor(parseItem('Item Class: Rings\nRarity: Rare\nX\nRuby Ring\n--------\n+30% to Fire Resistance'), 'poe1'), { exchange: false, items: [] });
});

test('ninja: info links and the hosts they may open', () => {
  const l = N.infoLinks({ name: "Kaom's Heart", rarity: 'Unique', slot: 'Body Armour' }, 'poe1');
  assert.strictEqual(l[0].url, "https://www.poewiki.net/wiki/Kaom's_Heart");
  assert.ok(N.isInfoPage(l[1].url) && !N.isInfoPage('https://evil.example/wiki'));
  assert.ok(N.infoLinks({ name: 'X', baseType: 'Ruby Ring', rarity: 'Rare', slot: 'Ring' }, 'poe2')[0].url.endsWith('/Ruby_Ring'));
});

test('map check: mods, your marks, and the build checks', () => {
  const M = require('../src/core/mapcheck');
  const it = parseItem('Item Class: Maps\nRarity: Rare\nForsaken Haunt\nCemetery Map\n--------\nMap Tier: 16\nItem Quantity: +80% (augmented)\n--------\nItem Level: 83\n--------\nPlayers have -12% to all maximum Resistances\nMonsters reflect 18% of Elemental Damage\nMonsters have 40% increased Area of Effect');
  assert.ok(M.isMap(it));
  assert.deepStrictEqual(M.modsOf(it), ['Players have -12% to all maximum Resistances', 'Monsters reflect 18% of Elemental Damage', 'Monsters have 40% increased Area of Effect']);
  const before = { TotalEHP: 24000, FireResist: 76, ColdResist: 76, LightningResist: 76, Life: 5000 };
  const pob = { before, results: [{ text: 'Players have -12% to all maximum Resistances', after: { ...before, TotalEHP: 17000, FireResist: 64, ColdResist: 64, LightningResist: 64 } }, { text: 'Monsters reflect 18% of Elemental Damage' }, { text: 'Monsters have 40% increased Area of Effect' }],
    damage: { Fire: 900, Physical: 100 }, minion: false };
  const c = M.check(it, pob, {});
  assert.strictEqual(c.rows[0].level, 'danger'); // -29% effective HP
  assert.match(c.rows[0].note, /effective HP -29\.2%/);
  assert.strictEqual(c.rows[1].level, 'danger'); // 90% elemental: reflected
  assert.strictEqual(c.rows[2].level, 'info');
  assert.strictEqual(c.verdict, 'danger');
  // your mark wins; a physical build doesn't care about elemental reflect
  const c2 = M.check(it, { ...pob, damage: { Physical: 1000 }, results: [] }, { [M.keyOf('Monsters have 40% increased Area of Effect')]: 'd' });
  assert.strictEqual(c2.rows[1].level, 'ok');
  assert.strictEqual(c2.rows[2].level, 'danger');
  assert.strictEqual(M.keyOf('Monsters reflect 18% of Elemental Damage'), M.keyOf('Monsters reflect 13% of Elemental Damage'));
  assert.strictEqual(M.nextMark(''), 'd'); assert.strictEqual(M.nextMark('g'), '');
});

test('loot filter: a section in front of your filter, replaced on the next run', () => {
  const F = require('../src/core/lootfilter');
  const s = F.build([{ slot: 'Ring', cls: 'Rings', bases: ['Two-Stone Ring'], affixes: ['Virile', 'of Tzteosh', 'Virile'] }, { slot: 'Boots', cls: 'Boots', bases: ['Two-Toned Boots'], affixes: ['Rotund'] }], { game: 'poe1', name: 'Berserker' });
  assert.match(s.text, /Class == "Rings"\n\tHasExplicitMod >=2 "Virile" "of Tzteosh"/);
  assert.ok(!/Class == "Boots"/.test(s.text)); // one top mod is not enough for a ">= 2" rule
  assert.match(s.text, /BaseType == "Two-Stone Ring" "Two-Toned Boots"\n\tItemLevel >= 82/);
  const mine = 'Show\n\tBaseType == "Mirror of Kalandra"\n';
  const once = F.merge(s, mine);
  assert.ok(once.endsWith(mine));
  const twice = F.merge(s, once);
  assert.strictEqual(twice, once); // not stacked
  // PoE2 filters have HasExplicitMod too
  const s2 = F.build([{ slot: 'Ring', cls: 'Rings', bases: ['Ruby Ring'], affixes: ['A', 'B'] }], { game: 'poe2' });
  assert.ok(/HasExplicitMod >=2 "A" "B"/.test(s2.text) && /ItemLevel >= 75/.test(s2.text));
  assert.deepStrictEqual(F.tagsFor('Ring 2', {}), ['ring']);
});

test('ninja: every exchange list in one request through the proxy', () => {
  assert.strictEqual(N.allExchangeUrl('Rise of the Abyssal', 'poe2'), 'https://poe2upgrade.com/ninja/poe2/exchange/all?league=Rise%20of%20the%20Abyssal');
  // the combined answer prices like the single lists
  const it = parseItem("Item Class: Stackable Currency\nRarity: Currency\nGemcutter's Prism\n--------\nStack Size: 2/20");
  assert.strictEqual(N.priceOf(it, { exchange: Object.values({ Currency: EX2, Runes: { core: EX2.core, items: [], lines: [] } }) }, 'poe2').total, 2);
});

test('ninja: the 7-day price history from the sparkline', () => {
  assert.deepStrictEqual(N.history({ data: [0, 10, null, 20], totalChange: 20 }), [0.833, 0.917, null, 1]);
  assert.deepStrictEqual(N.history({ data: [] }), []);
  assert.deepStrictEqual(N.history(null), []);
});

test('map check: 3.29 Thorns instead of reflect', () => {
  const M = require('../src/core/mapcheck');
  const phys = { damage: { Physical: 900, Fire: 10 } };
  assert.strictEqual(M.ruleFor('Rare Monsters have Physical Thorns', phys).level, 'warn');
  assert.strictEqual(M.ruleFor('Rare Monsters have Elemental Thorns', phys).level, 'ok');
  assert.strictEqual(M.ruleFor('Rare Monsters have Physical Thorns', { minion: true, damage: { Physical: 1 } }).level, 'ok');
});

test('map check: a 7-mod map keeps its mods with no number', () => {
  const M = require('../src/core/mapcheck');
  const mods = ['Players have -11% to all maximum Resistances', 'Monsters deal 97% extra Physical Damage as Fire',
    'Monsters gain a Frenzy Charge on Hit', 'Monsters gain 45% of Maximum Life as Extra Maximum Energy Shield',
    'Monsters gain 34% of their Physical Damage as Extra Chaos Damage', 'Monsters Inflict Withered for 2 seconds on Hit',
    'Players cannot Regenerate Life, Mana or Energy Shield'];
  const it = parseItem(['Item Class: Maps', 'Rarity: Rare', 'Pandemonium Frontier', 'Map (Tier 12)', '--------', 'Map Tier: 12', '--------', 'Item Level: 80', '--------', ...mods, '--------', 'Corrupted'].join('\n'));
  assert.deepStrictEqual(M.modsOf(it), mods);
  assert.strictEqual(M.check(it, { regen: 500, life: 3000 }, {}).verdict, 'warn');
});

test('map check: a unique map keeps its mods with no number', () => {
  const M = require('../src/core/mapcheck');
  const mods = ['Players cannot Regenerate Life, Mana or Energy Shield', 'Monsters deal 50% extra Physical Damage as Fire'];
  const it = parseItem(['Item Class: Maps', 'Rarity: Unique', 'Altered Distant Memory', 'Map (Tier 16)', '--------', 'Map Tier: 16', '--------', 'Item Level: 83', '--------', ...mods].join('\n'));
  assert.deepStrictEqual(M.modsOf(it), mods);
});

test('map check: other items still drop no-number text from a block over 6 lines', () => {
  const lines = ['+80 to maximum Life', '+20% to Fire Resistance', '+20% to Cold Resistance', '+20% to Lightning Resistance',
    '+10 to Strength', '+10 to Dexterity', 'Forged in the fires of Kitava'];
  const it = parseItem(['Item Class: Body Armours', 'Rarity: Rare', 'A', 'Plate Vest', '--------', 'Armour: 100', '--------', 'Item Level: 80', '--------', ...lines].join('\n'));
  assert.deepStrictEqual(it.lines.map((l) => l.text).filter((t) => lines.includes(t)), lines.slice(0, 6));
});

test('a unique with several versions is priced as the version it is, or flagged unsure', () => {
  const ninja = require('../src/core/ninja');
  const { parseItem } = require('../src/core/parser');
  const lines = [
    { name: 'Impresence', variant: 'Lightning', chaosValue: 400, divineValue: 2, listingCount: 30 },
    { name: 'Impresence', variant: 'Physical', chaosValue: 60, divineValue: 0.3, listingCount: 200 },
  ];
  const lightning = parseItem('Item Class: Amulets\nRarity: Unique\nImpresence\nOnyx Amulet\n--------\nItem Level: 84\n--------\nAdds 10 to 80 Lightning Damage\nConductivity has no Reservation');
  assert.equal(ninja.priceOf(lightning, { items: [{ lines }] }, 'poe1').variant, 'Lightning');
  const unknown = parseItem('Item Class: Amulets\nRarity: Unique\nImpresence\nOnyx Amulet\n--------\nItem Level: 84\n--------\n+10 to Strength');
  const p = ninja.priceOf(unknown, { items: [{ lines }] }, 'poe1');
  assert.equal(p.unsure, true);
  assert.equal(ninja.sellNote(p), null);
});

test('a Runeforged unique is priced on its own base, not the cheaper original', () => {
  const ninja = require('../src/core/ninja');
  const { parseItem } = require('../src/core/parser');
  const lines = [
    { name: "Winter's Bite", baseType: 'Runeforged Glass Shank', primaryValue: 4, listingCount: 46 },
    { name: "Winter's Bite", baseType: 'Glass Shank', primaryValue: 1, listingCount: 5133 },
  ];
  const forged = parseItem("Item Class: Daggers\nRarity: Unique\nWinter's Bite\nRuneforged Glass Shank\n--------\nItem Level: 50");
  const plain = parseItem("Item Class: Daggers\nRarity: Unique\nWinter's Bite\nGlass Shank\n--------\nItem Level: 20");
  assert.equal(ninja.pickLine(lines, forged, 'poe2').baseType, 'Runeforged Glass Shank');
  assert.equal(ninja.pickLine(lines, plain, 'poe2').baseType, 'Glass Shank');
});

test('ninja: an uncut gem copy without Item Class is priced by its level', () => {
  const gem = parseItem('Rarity: Currency\nUncut Skill Gem\n--------\nLevel: 20\n--------\nItem Level: 20\n--------\nCreates a Skill Gem');
  assert.equal(gem.name, 'Uncut Skill Gem');
  assert.equal(gem.itemClass, 'Stackable Currency');
  assert.equal(gem.raw.startsWith('Rarity:'), true);
  const ans = { core: { primary: 'divine', rates: { exalted: 400 }, items: [] },
    items: [{ id: 'uncut-skill-gem-20', name: 'Uncut Skill Gem (Level 20)' }, { id: 'uncut-skill-gem-19', name: 'Uncut Skill Gem (Level 19)' }],
    lines: [{ id: 'uncut-skill-gem-20', primaryValue: 3.32 }, { id: 'uncut-skill-gem-19', primaryValue: 0.02 }] };
  const p = N.priceOf(gem, { exchange: [ans] }, 'poe2');
  assert.equal(p.eachDiv, 3.32);
  assert.equal(N.currentLeague('Forbidden Rites', [{ name: 'Conquerors of Wraeclast' }, { name: 'Standard' }]), 'Conquerors of Wraeclast');
  assert.equal(N.currentLeague('Standard', [{ name: 'Conquerors of Wraeclast' }, { name: 'Standard' }]), 'Standard');
});

test('ninja: a tablet is priced on its base and rarity, and a wombgift on its item level', () => {
  const rare = parseItem('Item Class: Tablet\nRarity: Rare\nDoom\nAbyss Tablet\n--------\nItem Level: 80');
  const magic = parseItem('Item Class: Tablet\nRarity: Magic\nChallenger Abyss Tablet of Knowledge\n--------\nItem Level: 79');
  assert.deepStrictEqual(N.typesFor(rare, 'poe2'), { exchange: false, items: ['PrecursorTablets'] });
  const lines = [
    { name: 'Abyss Tablet', baseType: 'Abyss Tablet', variant: 'Rare', primaryValue: 0.42, listingCount: 10000 },
    { name: 'Abyss Tablet', baseType: 'Abyss Tablet', variant: 'Magic', primaryValue: 0.3, listingCount: 8000 },
    { name: 'Abyss Tablet', baseType: 'Abyss Tablet', variant: 'Normal', primaryValue: 0.2, listingCount: 1000 },
  ];
  assert.equal(N.priceOf(rare, { items: [{ core: { primary: 'divine', rates: { exalted: 400 } }, lines }] }, 'poe2').eachDiv, 0.42);
  assert.equal(N.priceOf(magic, { items: [{ core: { primary: 'divine', rates: { exalted: 400 } }, lines }] }, 'poe2').eachDiv, 0.3);
  const gift = parseItem('Item Class: Wombgifts\nRarity: Currency\nAncient Wombgift\n--------\nItem Level: 75');
  assert.deepStrictEqual(N.typesFor(gift, 'poe1').items, ['Wombgift']);
  const gifts = { lines: [
    { name: 'Ancient Wombgift', levelRequired: 40, chaosValue: 22, listingCount: 10 },
    { name: 'Ancient Wombgift', levelRequired: 75, chaosValue: 9, listingCount: 7198 },
  ] };
  assert.equal(N.priceOf(gift, { items: [gifts] }, 'poe1').each, 9);
  const valdo = parseItem("Item Class: Maps\nRarity: Unique\nDream Swathe\nValdo Map\n--------\nMap Tier: 16");
  assert.ok(N.typesFor(valdo, 'poe1').items.includes('ValdoMap'));
});
