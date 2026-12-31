'use strict';

// A weapon's own damage per second, worked out the way the trade site does it: the average of each
// damage range on the item times its attacks per second, physical, elemental and chaos added up for
// the total. The parser has already read these from the item's properties (they include the item's
// quality, runes and local mods), so this only collects them.
//
// The trade site shows physical DPS at 20% quality for a weapon below that. Checked against 10 PoE2
// dagger listings (2026-12-17): its pdps is the item's physical DPS x 1.2 / (1 + quality), whatever
// the weapon's local "% increased Physical Damage". In PoE1, quality adds to that local increase
// instead, so there it's (100 + inc + 20) / (100 + inc + quality). `q20` is that number, for weapons
// that can still take quality (quality.js canRaise).

const Q = require('./quality');

const r1 = (x) => Math.round(x * 10) / 10;

// item: the parser's output, game: 'poe2' (default) or 'poe1'
//   -> { total, phys, ele, chaos, aps, crit, quality, q20: { phys, total } | null } or null (not a weapon)
function weaponDps(item, game) {
  const s = (item && item.stats) || {};
  const aps = s['[Weapon] Attacks per Second'];
  const total = s['[Weapon] Total DPS'];
  if (!(aps > 0) || !(total > 0)) return null;
  const phys = s['[Weapon] Physical DPS'] || 0;
  const out = {
    total, phys, ele: s['[Weapon] Elemental DPS'] || 0, chaos: s['[Weapon] Chaos DPS'] || 0,
    aps, crit: s['[Weapon] Critical Hit Chance'] || null, quality: Q.currentQuality(item.raw), q20: null,
  };
  if (phys > 0 && Q.canRaise(item)) {
    const q = out.quality;
    const inc = game === 'poe1' ? s['#% increased Physical Damage'] || 0 : 0; // on a weapon these are local
    const physQ20 = r1(phys * (100 + inc + 20) / (100 + inc + q));
    out.q20 = { phys: physQ20, total: r1(total - phys + physQ20) };
  }
  return out;
}

module.exports = { weaponDps };
