// PoE2 1.0 weapon bases (Duelist swords, Shadow daggers and traps), including the 1.0.1
// Runeforged dagger and sword bases, from Path of Building 2's base data
// (src/Data/Bases dagger.lua, sword.lua, traptool.lua at the pinned commit in tools/get-pob.js).
// Many of these names don't say what they are (Cinquedea, Kopis, Montante, Mail Breaker...), so a
// build imported without Path of Building's own weapon types still gets the right item class.
'use strict';

const BASES = {
  'Daggers': [
    'Bloodletting Dagger', 'Charged Dirk', 'Cinquedea', 'Crescent Dagger', 'Crone Knife', 'Engraved Knife',
    'Ethereal Blade', 'Glass Shank', 'Hexed Blade', 'Honed Dagger', 'Mail Breaker', 'Midnight Dirk',
    'Moon Dagger', 'Obsidian Dagger', 'Ornate Knife', 'Parrying Dagger', 'Phantom Kris', 'Plate Piercer',
    'Ritual Dagger', 'Runeforged Bloodletting Dagger', 'Runeforged Crone Knife', 'Runeforged Glass Shank',
    'Simple Dagger', 'Skinning Knife', 'Spectral Kris', 'Storm Dagger', 'Winged Dagger',
  ],
  'One Hand Swords': [
    'Broadsword', 'Charred Shortsword', 'Commander Sword', 'Cutlass', 'Dark Blade', 'Energy Blade One Handed',
    'Falchion', 'Golden Blade', 'Gothic Sword', 'Imperial Sword', 'Kalguuran Shortsword', 'Kopis', 'Machete',
    'Messer', 'Molten Shortsword', 'Mortuary Sword', 'Runeforged Sanctuary Sword', 'Runeforged Shortsword',
    'Runic Shortsword', 'Sabre', 'Sanctuary Sword',
    'Scimitar', 'Shortsword', 'Sickle Sword', 'Slaughter Blade', 'Temporal Blade', 'Treasured Blade',
    'Vampiric Sword',
  ],
  'Two Hand Swords': [
    'Ancestral Sword', 'Arced Blade', 'Arming Longsword', 'Balanced Longsword', 'Bastard Sword',
    'Chieftain Sword', 'Claymore', 'Corroded Longsword', 'Covetous Blade', 'Cursed Blade', 'Dread Longsword',
    'Energy Blade Two Handed', 'Flamberge', 'Flourished Longsword', 'Greatsword', 'Holy Longsword',
    'Hungering Longsword', 'Keyblade', 'Khanda', 'Lithe Blade', 'Montante', 'Ornate Longsword',
    'Primordial Blade', 'Regalia Longsword', 'Rippled Longsword', 'Ritual Sword', 'Runeforged Arced Blade',
    'Runeforged Bastard Sword', 'Runemastered Vampiric Longsword', 'Saw Blade', 'Twilight Longsword',
    'Tyrant Blade', 'Vampiric Longsword',
  ],
  'Traps': [
    'Amphora Trap', "Arsonist's Trap", 'Basket Trap', 'Bladed Trap', 'Brazier Trap', 'Clamping Trap',
    'Clay Trap', 'Clockwork Trap', 'Conduit Trap', 'Heavy Trap', 'Hook Trap', 'Jaw Trap', 'Lead Trap',
    'Lethal Trap', 'Masterwork Trap', 'Mechanised Trap', 'Medallion Trap', 'Refined Trap', 'Snare Trap',
    'Spike Trap', 'Urn Trap', 'Voltaic Trap',
  ],
};

const CLASS_OF = new Map();
for (const [cls, names] of Object.entries(BASES)) for (const n of names) CLASS_OF.set(n.toLowerCase(), cls);
// every weapon and offhand base Path of Building knows, so an import doesn't guess from the name
const POB_CLASS = new Map(Object.entries(require('./poe2-base-classes.json')).map(([n, cls]) => [n.toLowerCase(), cls]));

// the item class of a PoE2 1.0 weapon base, or null
function newWeaponClass(base) {
  return CLASS_OF.get(String(base || '').trim().toLowerCase()) || null;
}
// the item class Path of Building gives this base, or null
function pobBaseClass(base) {
  return POB_CLASS.get(String(base || '').trim().toLowerCase()) || null;
}

// PoE2 1.0 split the item class "Shields" into Tower Shields (armour), Crest Shields (armour and
// energy shield) and Targes (armour and evasion); Path of Building still calls all of them "Shield".
// Three bases don't say which they are. Null when the base isn't one of the three.
function shieldClass(base) {
  const b = String(base || '');
  if (/\btower shield\b/i.test(b) || /\bglacial fortress\b/i.test(b) || /\bgolden shield\b/i.test(b)) return 'Tower Shields';
  if (/\bcrest shield\b/i.test(b)) return 'Crest Shields';
  if (/\btarge\b/i.test(b) || /\bvenerable defender\b/i.test(b)) return 'Targes';
  return null;
}

module.exports = { BASES, newWeaponClass, pobBaseClass, shieldClass };
