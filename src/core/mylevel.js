'use strict';

// Your character's level, for a guide build that follows it ("Follow my level" on My gear).
//
// Where it comes from, best first:
//   1. the game's log (Client.txt): the level-up lines of the in-game character this app character is
//      linked to (Characters), or of the character the League start route follows
//   2. the level you typed for levelling mode on Find upgrades
//   3. the log's most recent level-up of any of your characters (you're levelling the one you play)
// null when none of them is known. The log is only read when you've switched it on (League start's
// "Follow my zones", "switch character by the game's log") or the guide follows your level.
//
// in: { leveling: { on, level }, seen: { name: { level, at } } (routeChars for this game),
//       gameChar: the linked in-game name, routeChar: the route's character }
// out: { level, from: 'log' | 'typed' | 'log-latest', name } or null
function myLevel(o = {}) {
  const seen = o.seen && typeof o.seen === 'object' ? o.seen : {};
  const find = (name) => {
    if (!name) return null;
    const k = Object.keys(seen).find((x) => x.toLowerCase() === String(name).toLowerCase());
    return k && Number(seen[k].level) > 0 ? { level: Number(seen[k].level), name: k } : null;
  };
  const mine = find(o.gameChar) || (!o.gameChar ? find(o.routeChar) : null);
  if (mine) return { level: mine.level, from: 'log', name: mine.name };
  const lv = o.leveling;
  if (lv && lv.on && Number(lv.level) > 0) return { level: Math.min(100, Math.round(Number(lv.level))), from: 'typed', name: null };
  if (!o.gameChar) {
    const latest = Object.entries(seen).filter(([, v]) => v && Number(v.level) > 0).sort((a, b) => (Number(b[1].at) || 0) - (Number(a[1].at) || 0))[0];
    if (latest) return { level: Number(latest[1].level), from: 'log-latest', name: latest[0] };
  }
  return null;
}

module.exports = { myLevel };
