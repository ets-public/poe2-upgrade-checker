'use strict';

// When the trade site answers "Query is too complex. Please reduce the amount of filters used." for a
// search that has no smaller form of its own (a price check, Similar, By my weights, a saved search,
// or a gear search already at its smallest), make it one step smaller and try again. The site's limit
// moves: it's lower signed out and drops when the site is busy (league start), so no fixed size is safe.
// Each step drops what matters least first:
//   1. empty stat groups (they still count against the limit)
//   2. "not" groups (your ignored stats: they only hide listings)
//   3. the group with the most stat filters is cut to about half (a weight group keeps its heaviest
//      filters; a count group keeps its first ones and needs no more than it still has)
// Must-have filters (body.mustHaveIds, or the keepIds argument) are never dropped.
// Returns a new body, or null when there's nothing left to drop (one stat filter at most,
// or only must-have filters remain).
const clone = (o) => JSON.parse(JSON.stringify(o));
const live = (g) => (Array.isArray(g.filters) ? g.filters.filter((f) => !f.disabled) : []);
function statFilterCount(body) {
  const stats = (body && body.query && body.query.stats) || [];
  return stats.reduce((a, g) => a + live(g).length, 0);
}
function shrinkQuery(body, keepIds) {
  if (!body || !body.query || !Array.isArray(body.query.stats)) return null;
  const keep = new Set(keepIds || body.mustHaveIds || []);
  const b = clone(body);
  const stats = b.query.stats;
  const kept = (g) => live(g).filter((f) => keep.has(f.id));
  const droppable = (g) => live(g).filter((f) => !keep.has(f.id));
  const empty = stats.filter((g) => !live(g).length);
  if (empty.length && stats.length > 1) { b.query.stats = stats.filter((g) => live(g).length); return b; }
  const nots = stats.filter((g) => g.type === 'not');
  if (nots.length) { b.query.stats = stats.filter((g) => g.type !== 'not'); return b; }
  const droppableCount = stats.reduce((a, g) => a + droppable(g).length, 0);
  if (!droppableCount) return null;
  if (!keep.size && statFilterCount(b) <= 1) return null;
  // the biggest group (a weight group first on a tie: it's the one with the most to spare)
  let big = null;
  for (const g of stats) {
    const n = droppable(g).length;
    if (!n) continue;
    if (!big || n > droppable(big).length || (n === droppable(big).length && g.type === 'weight' && big.type !== 'weight')) big = g;
  }
  if (!big) return null;
  const n = droppable(big).length;
  if (n > 1) {
    let keepFilters = droppable(big);
    if (big.type === 'weight') keepFilters = keepFilters.slice().sort((x, y) => Math.abs((y.value && y.value.weight) || 0) - Math.abs((x.value && x.value.weight) || 0));
    big.filters = kept(big).concat(keepFilters.slice(0, Math.ceil(n / 2)));
    if (big.type === 'count' && big.value && big.value.min > droppable(big).length) big.value.min = droppable(big).length;
    return b;
  }
  // every other filter is down to one: drop the last group that isn't the search's score
  let i = stats.length - 1;
  while (i > 0 && (stats[i].type === 'weight' || !droppable(stats[i]).length)) i--;
  if (stats[i].type === 'weight' || !droppable(stats[i]).length) {
    i = stats.length - 1;
    while (i >= 0 && !droppable(stats[i]).length) i--;
  }
  if (i < 0) return null;
  const only = droppable(stats[i])[0];
  stats[i].filters = live(stats[i]).filter((f) => f.id !== only.id);
  if (!live(stats[i]).length) b.query.stats = stats.filter((g) => g !== stats[i]);
  return b;
}
// which part of the app a search came from, by its log label (for the usage statistics: only the
// part, never the search)
const COMPLEX_WHERE = ['gear', 'pob', 'spend', 'price', 'similar', 'weights', 'saved', 'other'];
function searchArea(label) {
  const w = String(label || '').trim().split(/\s+/)[0].toLowerCase();
  if (w === 'history' || w === 'alert') return 'saved';
  return COMPLEX_WHERE.includes(w) ? w : 'other';
}
module.exports = { shrinkQuery, statFilterCount, searchArea, COMPLEX_WHERE };
