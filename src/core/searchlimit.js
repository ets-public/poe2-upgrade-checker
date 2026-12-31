'use strict';

// How many trade searches are left, by the trade site's own rules and counts (its x-rate-limit
// headers). `log` is the times (ms) of the searches we know of, oldest first.
//   rules "5:10:60,30:300:1800"  = at most 5 in 10 s (else blocked 60 s), 30 in 300 s (else 1800 s)
//   state "1:10:0,12:300:0"      = 1 used in the last 10 s, 12 in the last 300 s, not blocked
const LOG_MAX = 1000; // the longest rule allows 600 in 6 hours

const triples = (v) => String(v || '').split(',').filter(Boolean).map((r) => r.split(':').map(Number));
const parseRules = (v) => triples(v).filter((x) => x[0] > 0 && x[1] > 0).map((x) => [x[0], x[1]]);

// Tops the log up to the site's counts: they include searches made in your browser, by other programs
// on your connection and before the app started. A search the site counts in the last 300 s but not in
// the last 60 s is at least 60 s old, so that's when it's put. (They were all put at "now" before: 40
// searches spread over 6 hours then looked like 40 in the last 5 minutes, and blocked you that long.)
// -> how long the site blocks us for, in ms
function topUp(log, rulesHeader, stateHeader, now) {
  let blocked = 0;
  const rules = triples(rulesHeader);
  const windows = triples(stateHeader).map(([used, sec, penalty], i) => {
    if (penalty > 0) blocked = Math.max(blocked, penalty * 1000);
    return { used: used || 0, sec: (rules[i] && rules[i][1]) || sec };
  }).filter((w) => w.sec > 0).sort((a, b) => a.sec - b.sec);
  let shorter = 0;
  for (const { used, sec } of windows) {
    const known = log.filter((t) => now - t < sec * 1000).length;
    for (let k = known; k < used; k++) log.push(now - shorter * 1000);
    shorter = sec;
  }
  log.sort((x, y) => x - y);
  if (log.length > LOG_MAX) log.splice(0, log.length - LOG_MAX);
  return blocked;
}

// ms until a search fits every rule, keeping one spare
function waitFor(log, rules, now) {
  let wait = 0;
  for (const [hits, sec] of rules) {
    const recent = log.filter((t) => now - t < sec * 1000);
    const room = Math.max(1, hits - 1);
    if (recent.length >= room) wait = Math.max(wait, recent[recent.length - room] + sec * 1000 - now + 250);
  }
  return wait;
}

module.exports = { LOG_MAX, parseRules, topUp, waitFor };
