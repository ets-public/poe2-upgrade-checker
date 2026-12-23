'use strict';

// Settings → Uninstall: removes the app and everything it keeps on this PC (core/uninstall.js says
// what), after one confirm box. An optional backup goes to Documents first.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { app, dialog, ipcMain } = require('electron');
const U = require('../core/uninstall');

module.exports = function (C) {
  function currentPlan() {
    return U.plan({
      platform: process.platform,
      packaged: app.isPackaged,
      execPath: process.execPath,
      resources: app.isPackaged ? process.resourcesPath : null,
      portableFile: process.env.PORTABLE_EXECUTABLE_FILE || null,
      appImage: process.env.APPIMAGE || null,
      userData: app.getPath('userData'),
      appData: app.getPath('appData'),
      localAppData: process.env.LOCALAPPDATA || null,
      home: os.homedir(),
      xdgConfig: process.env.XDG_CONFIG_HOME || null,
      xdgCache: process.env.XDG_CACHE_HOME || null,
      exists: (p) => { try { fs.statSync(p); return true; } catch (_) { return false; } },
    });
  }

  ipcMain.handle('uninstall:info', () => { const p = currentPlan(); return { mode: p.mode, program: p.program, data: p.data, text: U.describe(p) }; });

  ipcMain.handle('uninstall:run', async () => {
    const p = currentPlan();
    const win = C.settingsWin && !C.settingsWin.isDestroyed() ? C.settingsWin : undefined;
    const r = await dialog.showMessageBox(win, {
      type: 'warning', buttons: ['Uninstall', 'Cancel'], defaultId: 1, cancelId: 1, noLink: true,
      title: 'Uninstall PoE Upgrade Checker',
      message: 'Remove PoE Upgrade Checker and everything it keeps on this PC?',
      detail: [
        U.describe(p),
        `Your settings, characters, Path of Building builds, saved searches, sign-in and the log are deleted${p.data.length ? `:\n${p.data.map((d) => '  ' + d).join('\n')}` : '.'}`,
        "It stops starting when you log in. Loot filters you saved in the game's folder stay: the game uses them.",
        "This can't be undone.",
      ].join('\n\n'),
      checkboxLabel: 'Save a backup to my Documents folder first (for a reinstall later)',
      checkboxChecked: false,
    });
    if (r.response !== 0) return { ok: false, canceled: true };
    if (r.checkboxChecked) {
      const saved = C.backupTo(path.join(app.getPath('documents'), `PoE-Upgrade-Checker-backup-${new Date().toISOString().slice(0, 10)}.json`));
      if (!saved.ok) return { ok: false, error: `Nothing was removed: the backup couldn't be saved (${saved.error}).` };
    }
    // stop starting at login now, while the app can still do it (Windows keeps it in the registry)
    try { C.store.settings.startWithWindows = false; C.applyLoginItem(); } catch (err) { C.log('uninstall: login item: ' + err.message); }
    const win32 = process.platform === 'win32';
    const file = path.join(os.tmpdir(), `poe-upgrade-checker-uninstall-${Date.now()}.${win32 ? 'ps1' : 'sh'}`);
    try {
      // PowerShell 5 reads a file without a BOM in the old code page: the BOM keeps non-English folder names right
      fs.writeFileSync(file, (win32 ? '\ufeff' : '') + U.script(p, { platform: process.platform, pid: process.pid }), { mode: 0o700 });
      const child = win32
        ? spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', file], { detached: true, stdio: 'ignore', windowsHide: true })
        : spawn('/bin/sh', [file], { detached: true, stdio: 'ignore' });
      child.unref();
    } catch (err) {
      C.log('uninstall: ' + err.message);
      return { ok: false, error: `Couldn't start the uninstall: ${err.message}` };
    }
    C.log(`uninstall: ${p.mode}, removing ${p.data.length} folder(s) after quitting`);
    if (C.updates && C.updates.cancelInstallOnQuit) C.updates.cancelInstallOnQuit();
    // no more saving into folders that are about to go
    if (C.store) C.store.save = () => {};
    setTimeout(() => app.quit(), 300);
    return { ok: true };
  });

  return {};
};
