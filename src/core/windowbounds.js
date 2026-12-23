'use strict';

// Is a window's remembered place still on one of the screens? A monitor that was unplugged leaves
// places nobody can reach, and most of the app's windows have no frame to drag them back with.
// saved: { x, y, width, height }; displays: Electron's screen.getAllDisplays()
function onScreen(saved, displays) {
  if (!saved || !Number.isFinite(saved.x) || !Number.isFinite(saved.y)) return false;
  return (displays || []).some((d) => {
    const a = d.workArea;
    return saved.x >= a.x - 50 && saved.y >= a.y - 50 && saved.x < a.x + a.width - 100 && saved.y < a.y + a.height - 100;
  });
}

module.exports = { onScreen };
