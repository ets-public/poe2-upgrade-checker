'use strict';

// Settings → Uninstall: what "remove the app" takes away on this PC, and the small script that does it
// once the app has quit (a running program can't delete itself or its open files).
//
// Only these get removed: the app's data folders (settings, characters, builds, log, sign-in,
// caches), the updater's download cache, the "start when I log in" entry, and the program itself:
// the installed app through its own uninstaller, or the portable .exe / AppImage file you ran.
// Nothing in the game's folder is touched: loot filters you saved there stay, the game uses them.
const path = require('path');

const PRODUCT = 'PoE Upgrade Checker';
const UNINSTALLER = `Uninstall ${PRODUCT}.exe`;
// the data folder names the app has used: now (kept from before PoE1 support), the product name, and
// running from source (package name)
const DATA_NAMES = ['PoE2 Upgrade Checker', PRODUCT, 'poe2-upgrade-checker'];
const UPDATER_CACHE = 'poe2-upgrade-checker-updater';
const AUTOSTART_FILE = 'poe2-upgrade-checker.desktop';

// a path the script may delete: absolute, and one of the app's own names (or the program file we run from)
function safeTarget(p, { program, platform = process.platform } = {}) {
  const P = platform === 'win32' ? path.win32 : path.posix;
  if (!p || typeof p !== 'string' || !P.isAbsolute(p)) return false;
  const norm = P.resolve(p);
  if (norm === P.parse(norm).root) return false;
  const base = P.basename(norm);
  if (program) return /\.(exe|appimage)$/i.test(base);
  return DATA_NAMES.includes(base) || base === UPDATER_CACHE || base === AUTOSTART_FILE;
}

// What to remove. env: { platform, packaged, execPath, resources (the app's own resources folder), portableFile, appImage, userData, appData,
// localAppData, home, xdgConfig, xdgCache, exists(p) }
function plan(env) {
  const P = env.platform === 'win32' ? path.win32 : path.posix;
  const exists = env.exists || (() => true);
  const data = [];
  const add = (p) => { if (p && !data.includes(p) && safeTarget(p, { platform: env.platform }) && exists(p)) data.push(p); };
  add(env.userData);
  if (env.appData) for (const n of DATA_NAMES) add(P.join(env.appData, n));
  let program = null;
  let mode = 'source';
  if (env.platform === 'win32') {
    if (env.localAppData) add(P.join(env.localAppData, UPDATER_CACHE));
    const uninst = env.execPath ? P.join(P.dirname(env.execPath), UNINSTALLER) : null;
    if (env.portableFile) { mode = 'portable'; program = env.portableFile; } else if (env.packaged && uninst && exists(uninst)) { mode = 'installed'; program = uninst; } else if (env.packaged) mode = 'unknown';
  } else if (env.platform === 'linux') {
    const cache = env.xdgCache || (env.home ? P.join(env.home, '.cache') : null);
    if (cache) add(P.join(cache, UPDATER_CACHE));
    const config = env.xdgConfig || (env.home ? P.join(env.home, '.config') : null);
    if (config) add(P.join(config, 'autostart', AUTOSTART_FILE));
    if (env.appImage) { mode = 'appimage'; program = env.appImage; } else if (env.packaged) mode = 'unknown';
  } else if (env.packaged) mode = 'unknown';
  if (program && !safeTarget(program, { program: true, platform: env.platform })) { program = null; mode = 'unknown'; }
  return { mode, program, data, resources: env.resources || null };
}

// What the confirm box says about the program part
function describe(p, platform = process.platform) {
  const base = (f) => (platform === 'win32' ? path.win32 : path.posix).basename(f || '');
  return {
    installed: 'The app is uninstalled (program files, Start menu and desktop shortcuts, the entry in Windows Apps).',
    portable: `The portable file ${base(p.program)} is deleted.`,
    appimage: `The AppImage ${base(p.program)} is deleted.`,
    source: "You're running it from source: delete the folder yourself afterwards.",
    unknown: "The program file can't be found from here: delete it yourself afterwards.",
  }[p.mode];
}

// PowerShell: single-quoted strings only double their quotes, so any folder name is safe
const psq = (s) => `'${String(s).replace(/'/g, "''")}'`;
// sh: single quotes, a quote inside becomes '\''
const shq = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;

// The script that runs after the app quits: waits for it to close (up to a minute), runs the
// uninstaller quietly or deletes the program file, deletes the data folders (trying a few times while
// files are still being let go of), then deletes itself.
function script(p, { platform, pid }) {
  const n = Number(pid) || 0;
  if (platform === 'win32') {
    const lines = [
      "$ErrorActionPreference = 'SilentlyContinue'",
      `Wait-Process -Id ${n} -Timeout 60`,
      'Start-Sleep -Seconds 1',
      // the app's own helpers, if one is still running from the app's folder (their .exe files can't be
      // deleted while they run). The folder's name isn't the product's: the installed app is in
      // Programs/poe2-upgrade-checker, the portable one unpacks into a temporary folder.
      ...(p.resources ? [`Get-Process -Name 'pobhost','poekeys' | Where-Object { $_.Path -and $_.Path.StartsWith(${psq(path.win32.join(p.resources, path.win32.sep))}, 'OrdinalIgnoreCase') } | Stop-Process -Force`] : []),
    ];
    if (p.mode === 'installed') lines.push(`Start-Process -FilePath ${psq(p.program)} -ArgumentList '/S' -Wait`);
    const del = [...(p.mode === 'portable' ? [p.program] : []), ...p.data];
    if (del.length) {
      lines.push(`foreach ($t in @(${del.map(psq).join(', ')})) {`,
        '  for ($i = 0; $i -lt 15 -and (Test-Path -LiteralPath $t); $i++) {',
        '    Remove-Item -LiteralPath $t -Recurse -Force',
        '    if (Test-Path -LiteralPath $t) { Start-Sleep -Seconds 1 }',
        '  }',
        '}');
    }
    lines.push('Remove-Item -LiteralPath $MyInvocation.MyCommand.Path -Force', '');
    return lines.join('\r\n');
  }
  const del = [...(p.mode === 'appimage' ? [p.program] : []), ...p.data];
  return [
    '#!/bin/sh',
    `i=0; while kill -0 ${n} 2>/dev/null && [ $i -lt 120 ]; do sleep 0.5; i=$((i+1)); done`,
    'sleep 1',
    ...del.map((t) => `rm -rf -- ${shq(t)}`),
    'rm -f -- "$0"',
    '',
  ].join('\n');
}

module.exports = { plan, script, describe, safeTarget, UNINSTALLER, DATA_NAMES };
