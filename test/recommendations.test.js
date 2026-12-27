'use strict';

// The weaknesses the December 2026 review left open, fixed afterwards.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const Module = require('module');
const { spawnSync } = require('child_process');
const { Store } = require('../src/core/store');

const root = path.join(__dirname, '..');
const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'poe-rec-'));
const later = () => new Promise((r) => { setImmediate(r); });

// load a feature module with a stand-in for electron -> its ipc handlers and what it returns
function feature(name, C, electron = {}) {
  const handlers = {};
  const fake = { ipcMain: { handle: (n, fn) => { handlers[n] = fn; }, on() {} }, shell: {}, dialog: {}, ...electron };
  const load = Module._load;
  Module._load = function (req, ...rest) { return req === 'electron' ? fake : load.call(this, req, ...rest); };
  try {
    const p = require.resolve(`../src/features/${name}`);
    delete require.cache[p];
    return { api: require(p)(C), call: (n, ...a) => handlers[n](null, ...a) };
  } finally { Module._load = load; }
}

// ---------- alerts ----------
const ids = (from, n) => Array.from({ length: n }, (_, i) => 'id' + (from + i));
function alertSetup({ lastIds, found, indexed, fetchFails }) {
  const shown = []; const fetched = [];
  class Notification { constructor(o) { this.o = o; } on() {} show() { shown.push(this.o); } static isSupported() { return true; } }
  const at = Date.now() - 30 * 60000;
  const search = { id: 's1', name: 'Rings', league: 'L', game: 'poe2', body: {}, alert: true, lastIds, lastRun: at, itemClass: 'Rings' };
  const store = { data: { savedSearches: [search] }, settings: { divineRate: 100 }, save() {}, activeGame: () => 'poe2' };
  const C = { store, log() {}, inGame: (fn) => fn, tg: () => 'poe2', notifySettings() {}, refreshDivineRate: async () => {}, searchWait: () => 0, searchLog: [], G: () => ({ base: 'exalted', short: 'PoE2' }),
    gearOf: () => null, listingLib: { summarise: (x) => ({ priceEx: 5, priceText: '5 ex', id: x.id }) },
    runSearch: async () => ({ ok: true, ids: found, total: 500, searchId: 'q', near: true }),
    fetchListings: async (_l, _s, list) => { if (fetchFails) throw new Error('timeout'); fetched.push(...list); return list.map((id) => ({ id, listing: { indexed: indexed(id, at) } })); } };
  return { ...feature('saved', C, { Notification }), search, shown, fetched, at };
}
const old = (_id, at) => new Date(at - 5 * 86400000).toISOString();

test('alerts: an old listing that moves up into the first 100 is not new', async () => {
  const s = alertSetup({ lastIds: ids(0, 100), found: ids(1, 100), indexed: old });
  await s.call('alerts:run');
  assert.deepStrictEqual(s.fetched.slice(0, 1), ['id100']);
  assert.strictEqual(s.shown.length, 0);
});
test('alerts: on a busy search only the listings dated after the last check count', async () => {
  const s = alertSetup({ lastIds: ids(0, 100), found: ids(2, 100), indexed: (id, at) => (id === 'id101' ? new Date(at + 60000).toISOString() : old(id, at)) });
  await s.call('alerts:run');
  assert.strictEqual(s.shown.length, 1);
  assert.match(s.shown[0].title, /^1 new listing:/);
});
test('alerts: when the dates can\'t be read, the listings are kept for the next check', async () => {
  const s = alertSetup({ lastIds: ids(0, 100), found: ids(1, 100), indexed: old, fetchFails: true });
  await s.call('alerts:run');
  assert.strictEqual(s.shown.length, 0);
  assert.deepStrictEqual(s.search.lastIds, ids(0, 100));
  assert.strictEqual(s.search.idsAt, s.at, 'dates are compared with the check that read those listings');
});
test('alerts: a search with fewer than 100 listings works by id alone', async () => {
  const s = alertSetup({ lastIds: ids(0, 5), found: ids(0, 6), indexed: old });
  await s.call('alerts:run');
  assert.strictEqual(s.shown.length, 1);
});

// ---------- files ----------
test('safe write: replaces the file, leaves nothing behind, and a failure keeps the old one', () => {
  const { safeWrite } = require('../src/core/safewrite');
  const dir = tmpDir(); const f = path.join(dir, 'my.filter');
  safeWrite(f, 'one'); safeWrite(f, 'two');
  assert.strictEqual(fs.readFileSync(f, 'utf8'), 'two');
  assert.deepStrictEqual(fs.readdirSync(dir), ['my.filter']);
  const rename = fs.renameSync;
  fs.renameSync = () => { throw new Error('EPERM'); };
  try { assert.throws(() => safeWrite(f, 'three'), /EPERM/); } finally { fs.renameSync = rename; }
  assert.strictEqual(fs.readFileSync(f, 'utf8'), 'two');
  assert.deepStrictEqual(fs.readdirSync(dir), ['my.filter']);
});
test('safe write: a linked filter stays a link', { skip: process.platform === 'win32' }, () => {
  const { safeWrite } = require('../src/core/safewrite');
  const dir = tmpDir(); const real = path.join(dir, 'real.filter'); const link = path.join(dir, 'link.filter');
  fs.writeFileSync(real, 'one'); fs.symlinkSync(real, link);
  safeWrite(link, 'two');
  assert.ok(fs.lstatSync(link).isSymbolicLink());
  assert.strictEqual(fs.readFileSync(real, 'utf8'), 'two');
});
test('loot filters are never written straight over the old file', () => {
  for (const f of ['filtereditor', 'lootfilter']) assert.doesNotMatch(fs.readFileSync(path.join(root, 'src/features', f + '.js'), 'utf8'), /writeFileSync/);
});

// ---------- settings ----------
test('settings: seen items are short fingerprints, and the long ones from before still count', () => {
  const dir = tmpDir();
  const item = { itemClass: 'Rings', name: 'Gale Loop', lines: [{ text: '+30% to Fire Resistance' }], stats: { '#% to Fire Resistance': 30 } };
  let s = new Store(dir);
  s.data.seenItems = { 'Rings|Gale Loop|+30% to Fire Resistance': 1 };
  s.data.seenByClass = { Rings: { '#% to Fire Resistance': 1 } };
  s.save();
  s = new Store(dir);
  s.noteStats(item);
  assert.deepStrictEqual(Object.keys(s.data.seenItems).map((k) => k.length), [15]);
  assert.strictEqual(s.data.seenByClass.Rings['#% to Fire Resistance'], 1, 'counted twice');
  s.noteStats({ ...item, name: 'Other Loop' });
  assert.strictEqual(s.data.seenByClass.Rings['#% to Fire Resistance'], 2);
});
test('starting a character again keeps its in-game name', () => {
  const s = new Store(tmpDir());
  const id = s.data.activeProfile;
  s.linkProfile(id, 'MyWitch');
  const r = s.resetProfile(id);
  assert.strictEqual(s.profileForGameChar('poe2', 'mywitch'), r.id);
});

// ---------- an import cut short by a character switch ----------
test('build import: finished when you come back to the character', async () => {
  const store = new Store(tmpDir());
  const first = store.data.activeProfile; const second = store.createProfile('Other', false, 'poe2');
  store.switchProfile(first);
  store.setBuildGear({ Weapon: { name: 'Build Staff', itemClass: 'Staves', fromPob: true, raw: 'Item Class: Staves\nBuild Staff' } });
  store.setBuildUnread(first, true);
  let on = true;
  const base = { store, log() {}, tg: () => 'poe2', pobOn: () => on, inGame: (fn) => fn,
    pobEngine: () => ({ ensureLoaded: async () => ({ stats: {}, kind: 'spell', gearTypes: { 'Weapon 1': { type: 'Staff', subType: 'Warstaff', name: 'Build Staff' } } }), info: () => null }) };
  const f = feature('build', new Proxy(base, { get: (o, k) => (k in o ? o[k] : () => {}) }), { net: {}, app: { getPath: () => os.tmpdir() } });
  store.switchProfile(second);
  await f.api.finishImport();
  assert.ok(store.buildUnread(first), 'the other character must not use it up');
  store.switchProfile(first);
  on = false; await f.api.finishImport();
  assert.ok(store.buildUnread(first), 'kept while Path of Building is off');
  on = true; await f.api.finishImport();
  assert.strictEqual(store.buildGear().Weapon.itemClass, 'Quarterstaves');
  assert.strictEqual(store.equipped.Weapon, undefined);
  assert.ok(!store.buildUnread(first));
});

// ---------- currency exchange page ----------
test('currency exchange: another league gets its own prices, the same one keeps them', async () => {
  let league = 'Old'; const asked = [];
  const els = {};
  const el = (s) => els[s] || (els[s] = { value: '', innerHTML: '', textContent: '', addEventListener() {}, classList: { contains: () => true } });
  const window = { api: { exchangeTable: async () => { asked.push(league); return { ok: true, at: Date.now(), league, game: 'poe2', unit: 'ex', rows: [{ name: 'Divine Orb', each: 100, eachDiv: 1 }] }; }, exchangeLeague: async () => league } };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'src/ui/settings-exchange.js'), 'utf8'), { window, document: { querySelector: el }, setTimeout, clearTimeout });
  await window.exchangePage.show(false);
  await window.exchangePage.show(false);
  assert.deepStrictEqual(asked, ['Old']);
  league = 'New';
  await window.exchangePage.show(false);
  await later();
  assert.deepStrictEqual(asked, ['Old', 'New']);
  assert.match(els['#exMeta'].textContent, /New$/);
});

// ---------- release and deploy scripts ----------
test('release: a file git has never seen stops it before anything is added', (t) => {
  const script = fs.readFileSync(path.join(root, 'tools/release.ps1'), 'utf8');
  assert.ok(script.indexOf('ls-files --others --exclude-standard') < script.indexOf('Run-Git add -A'));
  // the real script, where PowerShell is installed (Windows)
  const ps = ['powershell', 'pwsh'].find((x) => spawnSync(x, ['-NoProfile', '-Command', 'exit 0']).status === 0);
  if (!ps) { t.diagnostic('no PowerShell here: only the order was checked'); return; }
  const dir = tmpDir(); const git = (...a) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { cwd: dir, encoding: 'utf8' });
  fs.mkdirSync(path.join(dir, 'tools'));
  fs.copyFileSync(path.join(root, 'tools/release.ps1'), path.join(dir, 'tools/release.ps1'));
  git('init', '-q', '-b', 'main'); git('add', '-A'); git('commit', '-q', '-m', 'x');
  git('remote', 'add', 'origin', path.join(dir, 'nowhere.git'));
  fs.writeFileSync(path.join(dir, 'passwords.txt'), 'secret');
  const r = spawnSync(ps, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(dir, 'tools/release.ps1'), '-Yes'], { cwd: dir, encoding: 'utf8' });
  assert.strictEqual(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /passwords\.txt/);
  assert.match(r.stdout, /Nothing was published/);
  assert.match(git('status', '--porcelain').stdout, /\?\? passwords\.txt/);
});
test('site deploy: an exact version of the upload tool', () => {
  assert.match(fs.readFileSync(path.join(root, 'deploy-site.bat'), 'utf8'), /wrangler@\d+\.\d+\.\d+\s/);
});
