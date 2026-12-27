'use strict';

// Stats every upgrade listing must have. Find upgrades still searches for the
// best item for the build; these stats are an extra requirement, not a name match.
const { groupOf, slotForClass } = require('./slots');
const { matchStat, localFor } = require('./trade/stats');

const MAX = 8;

function cleanMustHave(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [slot, list] of Object.entries(raw)) {
    if (!/^[A-Za-z][A-Za-z0-9 ]{0,30}$/.test(slot) || !Array.isArray(list)) continue;
    const rows = [];
    for (const row of list) {
      const key = row && typeof row.key === 'string' ? row.key.trim().slice(0, 180) : '';
      if (!key || rows.some((r) => r.key === key)) continue;
      const min = row.min === '' || row.min == null ? null : Number(row.min);
      rows.push({ key, min: Number.isFinite(min) ? min : null });
      if (rows.length >= MAX) break;
    }
    if (rows.length) out[slot] = rows;
  }
  return out;
}

function slotKey(item, target) {
  const slot = (item && item.slot) || (typeof target === 'string' ? target : '') || '';
  if ((slot === 'Offhand' || slot === 'Offhand 2') && item && slotForClass(item.itemClass) === 'Weapon') return 'Weapon';
  if (slot === 'Jewel' || /^Jewel \d+$/.test(slot)) return 'Jewel';
  return groupOf(slot) || slot;
}

function forItem(map, item, target) {
  const key = slotKey(item, target);
  const clean = cleanMustHave(map);
  return (key && clean[key]) || [];
}

function describe(rows) {
  return (rows || []).map((r) => (r.min == null ? r.key : `${r.key} (at least ${r.min})`)).join(', ');
}

// Adds an AND group. A stat the trade site does not know is returned in unmatched,
// and the caller must not search without it.
function applyMustHave(body, rows, opts = {}) {
  const picks = Array.isArray(rows) ? rows : [];
  if (!picks.length || !body || !body.query) return { unmatched: [], ids: [] };
  const filters = [];
  const equipment = {};
  const unmatched = [];
  const ids = [];
  for (const p of picks) {
    const preferLocal = localFor(p.key, opts.itemClass, opts.preferLocal);
    const m = matchStat(p.key, opts.statIndex, { preferLocal });
    if (!m) { unmatched.push(p.key); continue; }
    const value = {};
    if (p.min != null && Number.isFinite(Number(p.min))) value.min = Number(p.min);
    if (m.invert && value.min != null) { value.max = -value.min; delete value.min; }
    if (m.kind === 'equipment') {
      if (value.min != null && !(value.min > 0)) delete value.min;
      if (Object.keys(value).length) equipment[m.id] = value;
      else unmatched.push(p.key);
    } else {
      filters.push({ id: m.id, value, disabled: false });
      ids.push(m.id);
    }
  }
  if (filters.length) {
    body.query.stats = body.query.stats || [];
    body.query.stats.push({ type: 'and', filters });
  }
  if (Object.keys(equipment).length) {
    body.query.filters = body.query.filters || {};
    const eq = body.query.filters.equipment_filters || { filters: {} };
    eq.filters = { ...(eq.filters || {}), ...equipment };
    body.query.filters.equipment_filters = eq;
  }
  if (ids.length) body.mustHaveIds = ids;
  return { unmatched, ids };
}

// Put the saved requirements on a search body. An unmatched stat is an error:
// the search must not run without it.
function requireOn(body, map, item, target, opts = {}) {
  const rows = forItem(map, item, target);
  if (!rows.length) return { rows, note: '' };
  if (!opts.statIndex) return { rows, error: 'Could not load the trade site stat list, so the Must have stats could not be checked.' };
  const { unmatched } = applyMustHave(body, rows, {
    statIndex: opts.statIndex,
    itemClass: (item && item.itemClass) || opts.itemClass,
    preferLocal: opts.preferLocal,
  });
  if (unmatched.length) return { rows, error: `Must have could not match ${unmatched.join(', ')} on the trade site. The search was not run without it.` };
  return { rows, note: `Every listing must have ${describe(rows)}.` };
}

module.exports = { MAX, cleanMustHave, slotKey, forItem, describe, applyMustHave, requireOn };
