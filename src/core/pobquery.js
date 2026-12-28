'use strict';

// Path of Building's trade search used to hand back a full trade body
// ({ query: { stats, filters }, sort }). Current PoB returns only the inner
// query ({ stats, filters, status }). The trade site needs the full body,
// and a weighted search is sorted by that weight group.
function tradeBodyFromPob(query) {
  let q = query;
  if (typeof q === 'string') {
    try { q = JSON.parse(q); } catch (_) { return null; }
  }
  if (!q || typeof q !== 'object') return null;
  const inner = q.query && Array.isArray(q.query.stats) ? q.query : q;
  if (!Array.isArray(inner.stats)) return null;
  const status = inner.status && !Array.isArray(inner.status) && inner.status.option
    ? inner.status
    : { option: 'available' };
  return {
    query: { ...inner, status },
    sort: q.sort && typeof q.sort === 'object' && !Array.isArray(q.sort) ? q.sort : { 'statgroup.0': 'desc' },
  };
}

module.exports = { tradeBodyFromPob };
