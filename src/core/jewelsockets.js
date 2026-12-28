'use strict';

// Copied jewels go into the passive tree before Path of Building judges anything.
// The game text does not say which socket a jewel sits in, so a jewel already in
// the build keeps its socket when the name matches, and the rest fill empty
// sockets first, then sockets holding a jewel of the build's, in slot order. A
// socket with no copied jewel keeps the build's jewel, the same as every other
// slot you have not copied.

function placeJewels(sockets, jewels) {
  const list = (sockets || []).filter((s) => s && s.slot);
  const saved = (jewels || []).filter((j) => j && j.text);
  const used = new Set();
  const taken = new Set();
  const placed = [];

  const take = (sock, jewel) => {
    used.add(sock.slot);
    taken.add(jewel);
    placed.push({ slot: sock.slot, text: jewel.text });
  };

  for (const jewel of saved) {
    const hit = list.find((s) => !used.has(s.slot) && s.jewel && jewel.name && s.jewel === jewel.name && fits(s, jewel));
    if (hit) take(hit, jewel);
  }
  for (const jewel of saved) {
    if (taken.has(jewel)) continue;
    const free = (s) => !used.has(s.slot) && !s.cluster && fits(s, jewel);
    const hit = list.find((s) => free(s) && !s.jewel) || list.find(free);
    if (hit) take(hit, jewel);
  }
  return placed;
}

function fits(sock, jewel) {
  if (jewel.abyss) return !!sock.abyssal;
  return !sock.abyssal;
}

// Which socket results an upgrade check may use.
// replace: the jewel this search is for. That jewel is the comparison.
// allowEmpty: Where to spend may still fill a socket that is actually empty.
function jewelChoices(multi, opts = {}) {
  const usable = (multi || []).filter((m) => m && !m.replacingCluster);
  if (opts.allowEmpty) return usable;
  if (opts.replace) {
    const own = usable.filter((m) => m.replacing === opts.replace);
    if (own.length) return own;
    const occupied = usable.filter((m) => m.replacing);
    if (occupied.length) return occupied;
  }
  if (usable.some((m) => m.replacing)) return usable.filter((m) => m.replacing);
  return usable;
}

module.exports = { placeJewels, jewelChoices };
