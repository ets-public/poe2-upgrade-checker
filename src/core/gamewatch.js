'use strict';

// Is Path of Exile running? Read from the list of running programs (never the game itself): on
// Windows `tasklist` filtered to PathOfExile*, on Linux each process's name in /proc (the game runs
// under Proton as PathOfExile.exe / PathOfExileSteam.exe; Linux keeps 15 characters of a name).
// Used to restart into a downloaded update while the game is closed and to remind a new player to
// press the hotkey once the game is open.

const GAME = /^"?PathOfExile/i;

// tasklist /FI "IMAGENAME eq PathOfExile*" /FO CSV /NH -> true when a line names the game
function inTasklist(out) {
  return String(out || '').split(/\r?\n/).some((l) => GAME.test(l.trim()));
}
// names from /proc/<pid>/comm -> true when one is the game
function inProcNames(names) {
  return (names || []).some((n) => GAME.test(String(n || '').trim()));
}

// Restart into a downloaded update now? Only when it's ready, you haven't turned it off, the game has
// been closed for two checks in a row (not just loading or restarting) and no window of the app is in use.
function shouldRestart(s) {
  return !!(s && s.state === 'ready' && s.enabled !== false && s.offChecks >= 2 && !s.busy);
}

// Remind a new player to check an item? Once the guide is done, no item has ever been checked, the
// hotkey works and the game has just been seen open: once per app start, three times at most.
const NUDGE_MAX = 3;
function shouldNudge(s) {
  return !!(s && s.gameRunning && s.wizardDone && !s.checked && s.hotkeyOk && !s.nudgedThisRun && (s.nudges || 0) < NUDGE_MAX && !s.paused);
}

module.exports = { inTasklist, inProcNames, shouldRestart, shouldNudge, NUDGE_MAX };
