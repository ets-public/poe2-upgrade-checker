'use strict';

// Auto-update: the installed app and the AppImage update themselves from GitHub releases (betas: pre-releases).
// Moved out of main.js: it reaches the app's shared state and helpers through C (see main.js).
const { app, ipcMain, Notification } = require('electron');

const changelog = require('../core/changelog');
const updateState = require('../core/updatestate');

module.exports = function (C) {
  const upd = { state: 'idle', version: null, error: null, progress: null, checked: null, readyVersion: null, told: null };
  let autoUpdater = null;
  // the installed app and the AppImage update themselves; the portable .exe and other Linux builds don't
  function updaterAvailable() { return app.isPackaged && !process.env.PORTABLE_EXECUTABLE_DIR && (process.platform !== 'linux' || !!process.env.APPIMAGE); }
  // betas (pre-releases on GitHub) when you ask for them in Settings, or when you already run one
  // (0.5.0-beta.1 gets the next betas and then the release). Turning it off on a beta keeps that beta
  // until the next full release is newer.
  const wantBetas = () => C.store.settings.betaUpdates === true || /-/.test(app.getVersion());
  function setBetas() {
    if (!autoUpdater) return;
    autoUpdater.allowPrerelease = wantBetas();
    autoUpdater.checkForUpdates().catch((err) => C.log('update check: ' + err.message));
  }
  // The portable .exe and Linux builds other than the AppImage can't update themselves: look up the
  // newest release on GitHub (the same place the updater asks) every 6 hours, so the popup and
  // Settings can say a newer version is out, with a link to it.
  const RELEASES = 'https://api.github.com/repos/Tiberius1OOO/poe2-upgrade-checker/releases/latest';
  async function checkNewerRelease() {
    try {
      const r = await C.getJson(RELEASES);
      const v = String((r && r.tag_name) || '').replace(/^v/, '');
      if (!/^\d+\.\d+\.\d+$/.test(v) || r.prerelease || r.draft) return;
      upd.newer = changelog.cmp(v, app.getVersion()) > 0 ? { version: v, url: String(r.html_url || 'https://github.com/Tiberius1OOO/poe2-upgrade-checker/releases/latest') } : null;
      upd.checked = Date.now();
      C.notifySettings('update:changed');
    } catch (err) { C.log('release check: ' + err.message); }
  }
  function setupUpdater() {
    if (!updaterAvailable()) {
      upd.state = app.isPackaged ? 'portable' : 'dev';
      if (app.isPackaged) { setTimeout(checkNewerRelease, 20000); setInterval(checkNewerRelease, 6 * C.HOUR); }
      return;
    }
    try { ({ autoUpdater } = require('electron-updater')); } catch (err) { upd.state = 'unavailable'; C.log('updater: ' + err.message); return; }
    autoUpdater.autoDownload = C.store.settings.autoUpdate !== false;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.allowPrerelease = wantBetas();
    autoUpdater.logger = { info: (m) => C.log('updater: ' + m), warn: (m) => C.log('updater warn: ' + m), error: (m) => C.log('updater error: ' + m), debug: () => {} };
    const changed = () => { C.notifySettings('update:changed'); C.buildTrayMenu(); };
    autoUpdater.on('checking-for-update', () => { updateState.apply(upd, 'checking'); changed(); });
    autoUpdater.on('update-not-available', () => { updateState.apply(upd, 'none'); changed(); });
    autoUpdater.on('update-available', (i) => { updateState.apply(upd, 'available', { version: i.version, autoDownload: autoUpdater.autoDownload }); changed(); });
    autoUpdater.on('download-progress', (p) => { upd.progress = Math.round(p.percent); C.notifySettings('update:changed'); });
    // an AppImage update can land under a new file name: point "start when I log in" at it
    autoUpdater.on('appimage-filename-updated', (p) => { if (p) { process.env.APPIMAGE = p; C.applyLinuxAutostart(); } });
    autoUpdater.on('error', (err) => { updateState.apply(upd, 'error', { message: String((err && err.message) || err) }); changed(); });
    autoUpdater.on('update-downloaded', (i) => {
      const { notify } = updateState.apply(upd, 'downloaded', { version: i.version }); changed();
      if (!notify) return; // the same one, found again by a later check
      C.log(`update ${i.version} downloaded; installs on restart`);
      try {
        const n = new Notification({ title: `PoE Upgrade Checker ${i.version} is ready`, body: 'Click to restart and update now, or it installs next time you quit.', icon: C.ICON });
        n.on('click', () => autoUpdater.quitAndInstall(true, true));
        C.keepNotification(n);
        n.show();
      } catch (_) { /* ignore */ }
    });
    const check = () => autoUpdater.checkForUpdates().catch((err) => C.log('update check: ' + err.message));
    setTimeout(check, 15000);
    setInterval(check, 6 * C.HOUR);
  }
  // ---------- What's new: the release notes, once, after an update ----------
    let changelogText = null;
  function readChangelog() {
    if (changelogText != null) return changelogText;
    try { changelogText = require('fs').readFileSync(require('path').join(app.getAppPath(), 'CHANGELOG.md'), 'utf8'); } catch (_) { changelogText = ''; }
    return changelogText;
  }
  // the versions to show: newer than the one you last saw, up to this one (none on a first install)
  function whatsNew() {
    const cur = app.getVersion();
    const seen = C.store.settings.seenVersion;
    const md = readChangelog();
    // someone updating from before this was remembered: only this version's notes
    const from = seen || (C.store.settings.wizardDone ? null : cur);
    const pending = from !== cur && (!from || changelog.cmp(cur, from) > 0);
    const list = pending ? (from ? changelog.since(md, from, cur) : [changelog.notesFor(md, cur)].filter(Boolean)) : [changelog.notesFor(md, cur)].filter(Boolean);
    return { current: cur, pending: pending && list.length > 0, sections: list.slice(0, 5) };
  }
  function announceWhatsNew() {
    const w = whatsNew();
    if (!C.store.settings.seenVersion && !w.pending) { C.store.setSetting('seenVersion', w.current); return; } // a first install: nothing to announce
    if (!w.pending) return;
    try {
      const count = w.sections.reduce((t, s) => t + s.entries.length, 0);
      const n = new Notification({ title: `Updated to ${w.current}`, body: `${count} new thing${count === 1 ? '' : 's'} and fixes. Click to see what's new.`, icon: C.ICON });
      n.on('click', () => C.openSettings());
      C.keepNotification(n);
      n.show();
    } catch (_) { /* ignore */ }
  }
  ipcMain.handle('whatsnew:get', () => whatsNew());
  ipcMain.handle('whatsnew:seen', () => { C.store.setSetting('seenVersion', app.getVersion()); return true; });

  ipcMain.handle('update:status', () => ({ ...upd, current: app.getVersion() }));
  // what the popup says about updates: a downloaded one to restart into, or (builds that can't update
  // themselves) a newer release to get; null when there's nothing to say
  function popupInfo() {
    if (upd.state === 'ready' && upd.version) return { state: 'ready', version: upd.version };
    if (upd.newer && upd.newer.version) return { state: 'newer', version: upd.newer.version, newer: upd.newer };
    return null;
  }
  ipcMain.on('update:release', () => { if (upd.newer && /^https:\/\/github\.com\/Tiberius1OOO\/poe2-upgrade-checker\//.test(upd.newer.url)) require('electron').shell.openExternal(upd.newer.url); });
  ipcMain.handle('update:check', async () => {
    if (!autoUpdater) return { ...upd, current: app.getVersion() };
    try { await autoUpdater.checkForUpdates(); } catch (err) { updateState.apply(upd, 'error', { message: err.message }); }
    return { ...upd, current: app.getVersion() };
  });
  ipcMain.handle('update:download', async () => { if (autoUpdater) { upd.state = 'downloading'; autoUpdater.downloadUpdate().catch((e) => C.log('update download: ' + e.message)); } return upd; });
  ipcMain.on('update:install', () => { if (autoUpdater && upd.state === 'ready') autoUpdater.quitAndInstall(true, true); });
  ipcMain.handle('update:info', () => ({ current: app.getVersion(), beta: /-/.test(app.getVersion()), betas: wantBetas() }));
  // Uninstall: a downloaded update must not install itself as the app quits (it would bring the app back)
  function cancelInstallOnQuit() { if (autoUpdater) autoUpdater.autoInstallOnAppQuit = false; }
  return { upd, cancelInstallOnQuit, popupInfo, announceWhatsNew, whatsNew, setupUpdater, updaterAvailable, setBetas, updater: () => autoUpdater };
};
