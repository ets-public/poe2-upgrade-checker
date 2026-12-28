'use strict';

// Upgrades are judged against the items you copied in game. The loaded build's
// items are targets on the Build tab. They are not what you wear.
//
// Resistances imported from the build were calculated with the build's items, so
// those totals stay matched to the build until you copy a slot. A copied item
// then replaces the build's item in that slot only.
function judgeGear(equipped) {
  const out = {};
  for (const [slot, it] of Object.entries(equipped || {})) if (it) out[slot] = it;
  return out;
}

function resistGear(equipped, buildGear) {
  const out = {};
  for (const [slot, it] of Object.entries(buildGear || {})) if (it) out[slot] = it;
  for (const [slot, it] of Object.entries(equipped || {})) if (it) out[slot] = it;
  return out;
}

function slotItem(equipped, slot) {
  return (equipped && equipped[slot]) || null;
}

// Same unique or the same rare, or a rare whose gear score is already at least
// the build item's. Uniques have no gear score, so a different unique stays lit
// until Path of Building or the player says otherwise.
function aheadOf(have, want, haveScore, wantScore) {
  if (!have || !want) return false;
  const same = String(have.name || '') === String(want.name || '')
    && String(have.baseType || '') === String(want.baseType || '');
  if (same) return true;
  if (/unique/i.test(want.rarity || '') || /unique/i.test(have.rarity || '')) return false;
  return haveScore != null && wantScore != null && haveScore >= wantScore;
}

module.exports = { judgeGear, resistGear, slotItem, aheadOf };
