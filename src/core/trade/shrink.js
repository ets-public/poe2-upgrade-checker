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
// Returns a new body, or null when there's nothing left to drop (one stat filter at most).
const clone = (o) => JSON.parse(JSON.stringify(o));
const live = (g) => (Array.isArray(g.filters) ? g.filters.filter((f) => !f.disabled) : []);
function statFilterCount(body) {
  const stats = (body && body.query && body.query.stats) || [];
  return stats.reduce((a, g) => a + live(g).length, 0);
}
function shrinkQuery(body) {
  if (!body || !body.query || !Array.isArray(body.query.stats)) return null;
  const b = clone(body);
  const stats = b.query.stats;
  const empty = stats.filter((g) => !live(g).length);
  if (empty.length && stats.length > 1) { b.query.stats = stats.filter((g) => live(g).length); return b; }
  const nots = stats.filter((g) => g.type === 'not');
  if (nots.length) { b.query.stats = stats.filter((g) => g.type !== 'not'); return b; }
  if (statFilterCount(b) <= 1) return null;
  // the biggest group (a weight group first on a tie: it's the one with the most to spare)
  let big = null;
  for (const g of stats) {
    const n = live(g).length;
    if (!big || n > live(big).length || (n === live(big).length && g.type === 'weight' && big.type !== 'weight')) big = g;
  }
  const n = live(big).length;
  if (n > 1) {
    let keep = live(big);
    if (big.type === 'weight') keep = keep.slice().sort((x, y) => Math.abs((y.value && y.value.weight) || 0) - Math.abs((x.value && x.value.weight) || 0));
    big.filters = keep.slice(0, Math.ceil(n / 2));
    if (big.type === 'count' && big.value && big.value.min > big.filters.length) big.value.min = big.filters.length;
    return b;
  }
  // every group is down to one filter: drop the last group that isn't the search's score
  let i = stats.length - 1;
  while (i > 0 && stats[i].type === 'weight') i--;
  if (stats[i].type === 'weight') i = stats.length - 1;
  stats.splice(i, 1);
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
