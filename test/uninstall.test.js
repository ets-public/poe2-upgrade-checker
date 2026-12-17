'use strict';

const test = require('node:test');
const assert = require('node:assert');
const U = require('../src/core/uninstall');

const win = {
  platform: 'win32', packaged: true,
  execPath: 'C:\\Users\\A\\AppData\\Local\\Programs\\PoE Upgrade Checker\\PoE Upgrade Checker.exe',
  userData: 'C:\\Users\\A\\AppData\\Roaming\\PoE2 Upgrade Checker',
  appData: 'C:\\Users\\A\\AppData\\Roaming', localAppData: 'C:\\Users\\A\\AppData\\Local',
};

test('uninstall: installed Windows app runs its uninstaller and removes the data and updater cache', () => {
  const p = U.plan({ ...win, exists: () => true });
  assert.strictEqual(p.mode, 'installed');
  assert.strictEqual(p.program, 'C:\\Users\\A\\AppData\\Local\\Programs\\PoE Upgrade Checker\\Uninstall PoE Upgrade Checker.exe');
  assert.ok(p.data.includes('C:\\Users\\A\\AppData\\Roaming\\PoE2 Upgrade Checker'));
  assert.ok(p.data.includes('C:\\Users\\A\\AppData\\Local\\poe2-upgrade-checker-updater'));
  assert.strictEqual(new Set(p.data).size, p.data.length);
  const s = U.script(p, { platform: 'win32', pid: 4242 });
  assert.match(s, /Wait-Process -Id 4242/);
  assert.match(s, /Start-Process -FilePath 'C:\\Users\\A\\AppData\\Local\\Programs\\PoE Upgrade Checker\\Uninstall PoE Upgrade Checker\.exe' -ArgumentList '\/S'/);
  assert.match(s, /'C:\\Users\\A\\AppData\\Roaming\\PoE2 Upgrade Checker'/);
});

test('uninstall: only folders that exist are listed', () => {
  const p = U.plan({ ...win, exists: (x) => !/Local\\poe2-upgrade-checker-updater|Roaming\\PoE Upgrade Checker$|Roaming\\poe2-upgrade-checker$/.test(x) });
  assert.deepStrictEqual(p.data, ['C:\\Users\\A\\AppData\\Roaming\\PoE2 Upgrade Checker']);
});

test('uninstall: portable .exe deletes the file you ran, not an uninstaller', () => {
  const p = U.plan({ ...win, portableFile: "C:\\Users\\O'Neil\\Downloads\\PoE-Upgrade-Checker-Portable-0.5.10.exe", exists: () => true });
  assert.strictEqual(p.mode, 'portable');
  const s = U.script(p, { platform: 'win32', pid: 1 });
  assert.doesNotMatch(s, /Start-Process/);
  assert.match(s, /'C:\\Users\\O''Neil\\Downloads\\PoE-Upgrade-Checker-Portable-0\.5\.10\.exe'/); // quote doubled
});

test('uninstall: AppImage on Linux deletes the AppImage, data, cache and autostart entry', () => {
  const p = U.plan({ platform: 'linux', packaged: true, appImage: "/home/a/Apps/it's.AppImage", userData: '/home/a/.config/PoE2 Upgrade Checker', appData: '/home/a/.config', home: '/home/a', exists: () => true });
  assert.strictEqual(p.mode, 'appimage');
  assert.ok(p.data.includes('/home/a/.cache/poe2-upgrade-checker-updater'));
  assert.ok(p.data.includes('/home/a/.config/autostart/poe2-upgrade-checker.desktop'));
  const s = U.script(p, { platform: 'linux', pid: 99 });
  assert.match(s, /kill -0 99/);
  assert.ok(s.includes("rm -rf -- '/home/a/Apps/it'\\''s.AppImage'"));
  assert.ok(s.includes("rm -rf -- '/home/a/.config/PoE2 Upgrade Checker'"));
});

test('uninstall: never deletes anything that is not the app own', () => {
  assert.strictEqual(U.safeTarget('C:\\Users\\A\\AppData\\Roaming', { platform: 'win32' }), false);
  assert.strictEqual(U.safeTarget('C:\\', { platform: 'win32' }), false);
  assert.strictEqual(U.safeTarget('/', { platform: 'linux' }), false);
  assert.strictEqual(U.safeTarget('relative/PoE2 Upgrade Checker', { platform: 'linux' }), false);
  assert.strictEqual(U.safeTarget('/home/a/Documents', { program: true, platform: 'linux' }), false);
  // a strange data folder from Electron is left alone rather than deleted
  const p = U.plan({ platform: 'linux', packaged: true, userData: '/home/a', appData: '/home', home: '/home/a', exists: () => true });
  assert.ok(!p.data.includes('/home/a'));
  assert.strictEqual(p.mode, 'unknown');
  // running from source: data only
  const d = U.plan({ platform: 'win32', packaged: false, execPath: 'C:\\node\\electron.exe', userData: 'C:\\R\\poe2-upgrade-checker', appData: 'C:\\R', exists: () => true });
  assert.strictEqual(d.mode, 'source');
  assert.strictEqual(d.program, null);
  assert.match(U.describe(d, 'win32'), /from source/);
  assert.match(U.describe(U.plan({ ...win, portableFile: 'C:\\D\\p.exe', exists: () => true }), 'win32'), /portable file p\.exe/);
});
