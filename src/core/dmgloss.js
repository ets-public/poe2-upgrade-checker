'use strict';

// "No damage loss" in the trade results: does this listing cost you damage? Only Path of Building
// can tell (by your main skill's DPS). A listing it hasn't judged, or a build whose main skill deals
// no damage, counts as no loss: the filter hides only what it knows loses damage.
//   compare: a listing's comparison ({ verdict, pob: { dps: { pct }, noDamage } })
(function (root) {
  function losesDamage(compare) {
    if (!compare) return false;
    if (compare.verdict === 'dmgloss') return true;
    const p = compare.pob;
    if (!p || p.noDamage || !p.dps) return false;
    return typeof p.dps.pct === 'number' && p.dps.pct < 0;
  }

  const api = { losesDamage };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.dmgLoss = api;
})(typeof window !== 'undefined' ? window : this);
