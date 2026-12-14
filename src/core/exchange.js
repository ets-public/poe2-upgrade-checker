'use strict';

// The Currency Exchange in game takes whole numbers on both sides ("I want 3, I have 290").
// From poe.ninja's values this works out the whole-number pair closest to the market rate, and a
// table of what each currency is worth for the Currency exchange page.

// the smallest whole-number pair want:have whose rate is within `tol` of `rate` (have per one want),
// with have at most maxHave. rate 287.4 -> { want: 1, have: 287 }; rate 0.42 -> { want: 5, have: 2 }
function wholeRatio(rate, opts) {
  const r = Number(rate);
  if (!(r > 0) || !Number.isFinite(r)) return null;
  const tol = (opts && opts.tol) != null ? opts.tol : 0.01;
  const maxHave = (opts && opts.maxHave) || 5000;
  const maxWant = (opts && opts.maxWant) || 100;
  let best = null;
  for (let want = 1; want <= maxWant; want++) {
    const have = Math.max(1, Math.round(r * want));
    if (have > maxHave) break;
    const err = Math.abs(have / want - r) / r;
    if (!best || err < best.err - 1e-9) best = { want, have, err };
    if (err <= tol) break;
  }
  return best && { want: best.want, have: best.have, off: Math.round(best.err * 1000) / 10 };
}

const round = (v) => (v == null || !Number.isFinite(v) ? null : v >= 100 ? Math.round(v) : v >= 10 ? Math.round(v * 10) / 10 : v >= 1 ? Math.round(v * 100) / 100 : Math.round(v * 1000) / 1000);

// How to trade one currency (worth `each` of the base currency, `eachDiv` divines) on the exchange:
// against the divine when it's worth a divine or more, else against the base currency, else (cheap
// ones) so many of it for one base currency.
//   baseName: the game's base currency, 'Exalted Orb' (PoE2) or 'Chaos Orb' (PoE1)
// -> { text, want, have, wantName, haveName } or null
// "3 × Orb of Annulment ↔ 22 × Exalted Orb" (no plurals to get wrong)
const line = (a, an, b, bn) => `${a} × ${an} ↔ ${b} × ${bn}`;
function tradeHint(p, baseName) {
  if (!p || p.name == null) return null;
  const name = p.name;
  const isBase = String(name).toLowerCase() === String(baseName || '').toLowerCase();
  const isDiv = /^divine orb$/i.test(name);
  if (p.eachDiv != null && p.eachDiv >= 1 && !isDiv) {
    const rr = wholeRatio(p.eachDiv);
    return rr && { text: line(rr.want, name, rr.have, 'Divine Orb'), want: rr.want, have: rr.have, wantName: name, haveName: 'Divine Orb' };
  }
  if (isDiv && p.each > 0) return { text: line(1, name, Math.round(p.each), baseName), want: 1, have: Math.round(p.each), wantName: name, haveName: baseName };
  if (isBase) return null;
  if (p.each == null || !(p.each > 0)) return null;
  if (p.each >= 1) {
    const rr = wholeRatio(p.each);
    return rr && { text: line(rr.want, name, rr.have, baseName), want: rr.want, have: rr.have, wantName: name, haveName: baseName };
  }
  const rr = wholeRatio(1 / p.each);
  return rr && { text: line(rr.have, name, rr.want, baseName), want: rr.have, have: rr.want, wantName: name, haveName: baseName };
}

const baseNameOf = (base) => (base === 'chaos' ? 'Chaos Orb' : 'Exalted Orb');

// The page's table from poe.ninja exchange answers: every currency-like thing with its value,
// most traded first. answers: [exchange overview answers]; game: { base } from core/games
function table(answers, game, opts) {
  const ninja = require('./ninja');
  const seen = new Map();
  for (const ans of answers || []) {
    for (const e of ninja.exchangeIndex(ans).values()) {
      const key = e.name.toLowerCase();
      if (seen.has(key)) continue;
      const each = ninja.convert(e.value, e.core, game.base);
      const eachDiv = ninja.convert(e.value, e.core, 'divine');
      if (each == null && eachDiv == null) continue;
      const row = { name: e.name, category: e.category || null, each: round(each), eachDiv: round(eachDiv), change: e.change, volume: e.volume || 0 };
      row.hint = tradeHint(row, baseNameOf(game.base));
      seen.set(key, row);
    }
  }
  let rows = [...seen.values()];
  const q = String((opts && opts.filter) || '').trim().toLowerCase();
  if (q) rows = rows.filter((r) => r.name.toLowerCase().includes(q) || String(r.category || '').toLowerCase().includes(q));
  rows.sort((a, b) => (b.volume - a.volume) || ((b.each || 0) - (a.each || 0)));
  return rows.slice(0, (opts && opts.limit) || 200);
}

// "I have 340 Chaos Orbs: how many Exalted Orbs?" from two rows' values in the base currency
function convertAmount(amount, from, to) {
  const a = Number(amount);
  if (!(a > 0) || !from || !to || !(from.each > 0) || !(to.each > 0)) return null;
  return round((a * from.each) / to.each);
}

module.exports = { wholeRatio, tradeHint, table, convertAmount, baseNameOf };
