'use strict';

// How "complex" the trade site finds a search, and how to make one fit before it goes out.
//
// Signed out, the trade site refuses a search as "Query is too complex... Logging in will increase this
// limit" by a budget that counts the WHOLE search, not only its stats. Measured on the PoE2 trade site
// (2026-12-31, signed out, 30 searches), this model fits every answer:
//   - each stat filter: 1 (with or without a min/max)
//   - each stat group: 1, and 1 more for a group with its own value (count, weight)
//   - each item filter (category, rarity, corrupted, listing age...): 1, or 2 for a range (ev, pdps,
//     ilvl, even with only a min)
//   - an item name or base type: 1 each; the listing status: 0
// and a search costing more than 14 is refused (an "and" group of 10 stats with category, rarity and
// listing age passes at 14; 11 stats, or 10 with "not corrupted" added, is refused at 15).
// So a price check on a weapon (category, rarity, physical and elemental DPS ranges, corrupted, listing
// age = 8) has room for only a few stats, however the stats are cut. Signed in the limit is higher
// and not known, so searches are only fitted signed out.
const SIGNED_OUT_LIMIT = 14;

const live = (g) => (Array.isArray(g.filters) ? g.filters.filter((f) => !f.disabled) : []);
const isRange = (v) => v && typeof v === 'object' && !('option' in v) && ('min' in v || 'max' in v);

function queryCost(body) {
  const q = body && body.query;
  if (!q) return 0;
  let n = 0;
  for (const g of q.stats || []) {
    n += live(g).length + 1;
    if (g.value && typeof g.value === 'object') n += 1;
  }
  for (const grp of Object.values(q.filters || {})) {
    if (!grp || grp.disabled) continue;
    for (const v of Object.values(grp.filters || {})) {
      if (v == null) continue;
      n += isRange(v) ? 2 : 1;
    }
  }
  if (q.name) n += 1;
  if (q.type) n += 1;
  return n;
}

const clone = (o) => JSON.parse(JSON.stringify(o));

// One step smaller, keeping as much of the search as it can: an empty group, then ignored stats
// ("not"), then ONE stat from the biggest group (a weight group's lightest, an and/count group's last:
// the builders put the stats that matter most first), then a whole one-stat group that isn't the
// search's score. Must-have stats (keepIds / body.mustHaveIds) stay. null: no stat left to drop.
function trimStat(body, keepIds) {
  if (!body || !body.query || !Array.isArray(body.query.stats) || !body.query.stats.length) return null;
  const keep = new Set(keepIds || body.mustHaveIds || []);
  const b = clone(body);
  const stats = b.query.stats;
  const droppable = (g) => live(g).filter((f) => !keep.has(f.id));
  const empty = stats.filter((g) => !live(g).length);
  if (empty.length) { b.query.stats = stats.filter((g) => live(g).length); return b; }
  const not = stats.findIndex((g) => g.type === 'not');
  if (not >= 0) { stats.splice(not, 1); return b; }
  // a count group that needs every stat it has is an "and" group that costs more: merge it
  const all = stats.findIndex((g) => g.type === 'count' && g.value && g.value.max == null && g.value.min >= live(g).length);
  if (all >= 0) {
    const g = stats[all];
    const and = stats.find((x) => x.type === 'and');
    if (and) { and.filters = live(and).concat(live(g)); stats.splice(all, 1); } else { g.type = 'and'; delete g.value; g.filters = live(g); }
    return b;
  }
  let big = null;
  for (const g of stats) {
    const n = droppable(g).length;
    if (n > 1 && (!big || n > droppable(big).length)) big = g;
  }
  if (big) {
    const d = droppable(big);
    let out = d[d.length - 1];
    if (big.type === 'weight') out = d.reduce((a, x) => (Math.abs((x.value && x.value.weight) || 0) < Math.abs((a.value && a.value.weight) || 0) ? x : a), d[0]);
    big.filters = live(big).filter((f) => f !== out);
    const left = live(big).length;
    if (big.type === 'count' && big.value && big.value.min > left) big.value.min = left;
    return b;
  }
  // one droppable stat per group at most: drop a group, the score group (weight) last
  let i = -1;
  for (let k = stats.length - 1; k >= 0; k--) if (droppable(stats[k]).length && stats[k].type !== 'weight') { i = k; break; }
  if (i < 0) for (let k = stats.length - 1; k >= 0; k--) if (droppable(stats[k]).length) { i = k; break; }
  if (i < 0) return null;
  if (statCount(b) <= 1 && !keep.size) return null;
  const only = droppable(stats[i])[0];
  stats[i].filters = live(stats[i]).filter((f) => f !== only);
  if (!live(stats[i]).length) stats.splice(i, 1);
  else if (stats[i].type === 'count' && stats[i].value && stats[i].value.min > live(stats[i]).length) stats[i].value.min = live(stats[i]).length;
  return b;
}
function statCount(body) {
  return ((body && body.query && body.query.stats) || []).reduce((a, g) => a + live(g).length, 0);
}

// Item filters that can go when the stats can't shrink any more, least important first. What the
// search is for (category, rarity, corrupted, name, base type, map tier) is never dropped.
const DROP_ORDER = [
  ['req_filters', '*'],
  ['misc_filters', 'quality'], ['misc_filters', 'ilvl'], ['misc_filters', 'gem_level'], ['misc_filters', 'gem_sockets'],
  ['misc_filters', 'twice_corrupted'],
  ['socket_filters', '*'],
  ['equipment_filters', 'aps'], ['equipment_filters', 'crit'], ['equipment_filters', 'block'], ['equipment_filters', 'spirit'],
  ['equipment_filters', 'rune_sockets'],
  ['trade_filters', 'indexed'],
  ['equipment_filters', '*'],
  ['map_filters', '!map_tier'],
];
function dropItemFilter(body) {
  const f = body && body.query && body.query.filters;
  if (!f) return null;
  for (const [grp, key] of DROP_ORDER) {
    const g = f[grp] && f[grp].filters;
    if (!g) continue;
    const keys = Object.keys(g).filter((k) => (key === '*' ? true : key[0] === '!' ? k !== key.slice(1) : k === key || (key === 'twice_corrupted' && /^(twice|double|doubly)_corrupted$|^corrupted_twice$/.test(k))));
    if (!keys.length) continue;
    const b = clone(body);
    delete b.query.filters[grp].filters[keys[keys.length - 1]];
    if (!Object.keys(b.query.filters[grp].filters).length) delete b.query.filters[grp];
    return b;
  }
  return null;
}

// The search made small enough for `limit`: stats first, one at a time, then the least important item
// filters. Returns { body, trimmed } (trimmed: how many steps; 0 = sent as it was). If nothing more can
// go, the smallest form is returned and the trade site has the last word.
function fitQuery(body, limit = SIGNED_OUT_LIMIT, keepIds) {
  let b = body; let trimmed = 0;
  while (queryCost(b) > limit && trimmed < 60) {
    const next = trimStat(b, keepIds) || dropItemFilter(b);
    if (!next) break;
    b = next; trimmed++;
  }
  return { body: b, trimmed };
}

module.exports = { SIGNED_OUT_LIMIT, queryCost, trimStat, dropItemFilter, fitQuery };
