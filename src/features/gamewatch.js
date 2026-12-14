'use strict';

// Watches whether Path of Exile is running (the list of running programs, once a minute, only while
// something needs it) for two things:
//  - a downloaded update installs and the app restarts by itself while the game is closed
//    (Settings → Startup & updates → "Restart into updates while the game is closed")
//  - after the first-run guide, until you've checked your first item, a reminder to hover an item
//    and press the hotkey when the game opens
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { Notification, BrowserWindow } = require('electron');
const watch = require('../core/gamewatch');

module.exports = function (C) {
  const POLL = 60000;
  let running = null; // null: not known yet
  let offChecks = 0;
  let nudgedThisRun = false;
  let timer = null;

  function isRunning() {
    return new Promise((resolve) => {
      if (process.platform === 'win32') {
        execFile('tasklist', ['/FI', 'IMAGENAME eq PathOfExile*', '/FO', 'CSV', '/NH'], { windowsHide: true, timeout: 15000 }, (err, out) => resolve(err ? null : watch.inTasklist(out)));
        return;
      }
      if (process.platform === 'linux') {
        try {
          const names = [];
          for (const pid of fs.readdirSync('/proc')) {
            if (!/^\d+$/.test(pid)) continue;
            try { names.push(fs.readFileSync(path.join('/proc', pid, 'comm'), 'utf8')); } catch (_) { /* gone */ }
          }
          resolve(watch.inProcNames(names));
        } catch (_) { resolve(null); }
        return;
      }
      resolve(null);
    });
  }

  const updateReady = () => { const u = C.updates && C.updates.upd; return !!(u && u.state === 'ready'); };
  const nudgeOpen = () => C.store.settings.wizardDone === true && !C.store.data.statsChecked && (C.store.data.firstCheckNudges || 0) < watch.NUDGE_MAX && !nudgedThisRun;
  // a window of the app in use: don't restart under you
  function busy() {
    if (C.popup && !C.popup.isDestroyed() && C.popup.isVisible()) return true;
    return BrowserWindow.getAllWindows().some((w) => !w.isDestroyed() && w.isVisible() && w.isFocused());
  }

  function nudge() {
    nudgedThisRun = true;
    C.store.data.firstCheckNudges = (C.store.data.firstCheckNudges || 0) + 1;
    try { C.store.save(); } catch (_) { /* saved next time */ }
    const key = (C.hotkeyStatus && C.hotkeyStatus.accelerator) || 'F2';
    const p1 = C.tg() === 'poe1';
    try {
      const n = new Notification({
        title: `${p1 ? 'Path of Exile' : 'Path of Exile 2'} is open`,
        body: `Hover any item in game and press ${key}: the app shows if it's an upgrade for your build.${p1 && !C.pobXml() ? ' Load your Path of Building build on My gear first.' : ''}`,
        icon: C.ICON,
      });
      n.on('click', () => C.openSettings());
      C.keepNotification(n);
      n.show();
    } catch (_) { /* ignore */ }
    C.log('reminded to check a first item (game open)');
  }

  async function tick() {
    timer = null;
    const needRestart = updateReady() && C.store.settings.autoRestartUpdate !== false;
    const needNudge = nudgeOpen();
    if (needRestart || needNudge) {
      const now = await isRunning();
      if (now != null) {
        const was = running;
        running = now;
        offChecks = now ? 0 : offChecks + 1;
        if (now && was !== true && watch.shouldNudge({
          gameRunning: true, wizardDone: C.store.settings.wizardDone === true, checked: !!C.store.data.statsChecked,
          hotkeyOk: !!(C.hotkeyStatus && C.hotkeyStatus.ok), nudgedThisRun, nudges: C.store.data.firstCheckNudges || 0, paused: !!C.store.settings.paused,
        })) nudge();
        if (watch.shouldRestart({ state: C.updates.upd.state, enabled: C.store.settings.autoRestartUpdate, offChecks, busy: busy() })) {
          C.log(`game closed: restarting to install ${C.updates.upd.version}`);
          const u = C.updates.updater();
          if (u) { u.quitAndInstall(true, true); return; }
        }
      }
    } else { running = null; offChecks = 0; }
    timer = setTimeout(tick, POLL);
  }

  function start() { if (!timer) timer = setTimeout(tick, 20000); }
  return { start, gameRunning: () => running };
};
