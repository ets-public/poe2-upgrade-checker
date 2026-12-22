'use strict';

// Linux: the app needs X11 (XWayland on Wayland desktops) for windows placed over the game. Chromium
// picks its display system before any of the app's code runs, so a switch set from the code comes too
// late: the window process then talks X11 to a Wayland GPU process, and no window ever shows. The
// switch has to be on the command line, so a start without it is started again with it, once.
const FLAG = '--ozone-platform=x11';
const MARK = 'POE_CHECKER_X11_AT'; // when the app started itself again (an environment variable, so the new copy sees it)

// argv: process.argv. Returns the arguments to start again with, or null to carry on.
function x11Args(platform, argv, env = {}, now = Date.now()) {
  if (platform !== 'linux') return null;
  const args = (argv || []).slice(1);
  if (args.some((a) => /^--ozone-platform(-hint)?(=|$)/.test(String(a)))) return null; // ours, or the player's own choice
  if (now - Number(env[MARK] || 0) < 30000) return null; // started again a moment ago and the switch got lost: never a loop
  if (!env.DISPLAY || !env.WAYLAND_DISPLAY) return null; // plain X11 picks it by itself; no XWayland: nothing to switch to
  return [...args, FLAG];
}
module.exports = { x11Args, FLAG, MARK };
