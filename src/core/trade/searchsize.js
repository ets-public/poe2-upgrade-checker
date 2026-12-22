'use strict';

// The size of a search the trade site took last time ("signed" in or "anon"), so the next one starts
// there instead of spending searches on sizes it refuses. Kept for a day only: the site's limit moves
// (it drops when the site is busy), and one refusal must not leave every later search at the smallest
// size. A plain number is from before 0.5.11, when it was kept for good: not used.
const KEEP_MS = 24 * 3600 * 1000;

function startSize(saved, key, count, now = Date.now()) {
  const kept = saved && saved[key];
  if (!kept || typeof kept !== 'object' || !(now - (kept.at || 0) < KEEP_MS)) return 0;
  return Math.max(0, Math.min(Number(kept.size) || 0, count - 1));
}
function rememberSize(saved, key, size, now = Date.now()) {
  return { ...(saved || {}), [key]: { size, at: now } };
}
module.exports = { startSize, rememberSize };
