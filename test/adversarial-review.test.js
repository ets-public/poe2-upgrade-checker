'use strict';

// Bugs found in the December 2026 review: each test failed before its fix.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');
const { parseItem } = require('../src/core/parser');
const Store = [require('../src/core/store')].map((m) => m.Store || m)[0];

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'poe-review-'));
const later = () => new Promise((r) => { setImmediate(r); });
const deferred = () => { const d = {}; d.promise = new Promise((res, rej) => { d.resolve = res; d.reject = rej; }); return d; };

// load a feature module with a stand-in for electron -> its ipc handlers and what it returns
function feature(name, C, electron = {}) {
  const handlers = {};
  const fake = { ipcMain: { handle: (n, fn) => { handlers[n] = fn; }, on: (n, fn) => { handlers[n] = fn; } }, Notification: function () {}, BrowserWindow: function () {}, shell: {}, dialog: {}, ...electron };
  const load = Module._load;
  Module._load = function (req, ...rest) { return req === 'electron' ? fake : load.call(this, req, ...rest); };
  try {
    const p = require.resolve(`../src/features/${name}`);
    delete require.cache[p];
    const api = require(p)(C);
    return { api, call: (n, ...a) => handlers[n](null, ...a) };
  } finally { Module._load = load; }
}

// ---------- settings file ----------
test('settings: an empty file after a power cut goes back to the last good copy', () => {
  const dir = tmpDir();
  let s = new Store(dir);
  s.setSetting('hotkey', 'F7');
  s = new Store(dir); // a normal start keeps a copy
  fs.writeFileSync(s.file, '');
  const back = new Store(dir);
  assert.strictEqual(back.settings.hotkey, 'F7');
  assert.strictEqual(back.recovered, '.bak');
  assert.ok(!back.loadError);
  assert.ok(fs.readdirSync(dir).some((f) => /unreadable/.test(f)), 'the damaged file is kept');
  // and a damaged file never replaces the good copy
  assert.strictEqual(JSON.parse(fs.readFileSync(s.file + '.bak', 'utf8')).settings.hotkey, 'F7');
});

// ---------- updates ----------
test('updates: the 6-hourly check keeps a downloaded update ready, and says it once', () => {
  const { apply } = require('../src/core/updatestate');
  const u = { state: 'idle' };
  apply(u, 'checking'); apply(u, 'available', { version: '0.6.0', autoDownload: true });
  assert.strictEqual(u.state, 'downloading');
  assert.strictEqual(apply(u, 'downloaded', { version: '0.6.0' }).notify, true);
  for (const [ev, info] of [['checking'], ['error', { message: 'net::ERR' }], ['checking'], ['available', { version: '0.6.0', autoDownload: true }], ['none']]) {
    apply(u, ev, info);
    assert.strictEqual(u.state, 'ready', ev);
    assert.strictEqual(u.version, '0.6.0');
  }
  assert.strictEqual(apply(u, 'downloaded', { version: '0.6.0' }).notify, false);
  // a newer one: its download replaces the old file, so it's not ready until that's done
  apply(u, 'available', { version: '0.6.1', autoDownload: true });
  assert.strictEqual(u.state, 'downloading');
  apply(u, 'error', { message: 'broken\nstack' });
  assert.deepStrictEqual([u.state, u.error], ['error', 'broken']);
  apply(u, 'downloaded', { version: '0.6.1' });
  assert.strictEqual(u.state, 'ready');
});

test('what\'s new: beta.10 is newer than beta.9', () => {
  const { cmp } = require('../src/core/changelog');
  assert.ok(cmp('0.6.0-beta.10', '0.6.0-beta.9') > 0);
  assert.ok(cmp('0.6.0', '0.6.0-beta.10') > 0);
});

// ---------- uninstall ----------
test('uninstall: stops the helpers running from the app\'s real folder', () => {
  const U = require('../src/core/uninstall');
  // electron-builder's one-click installer names the folder after the package, not the product
  const dir = 'C:\\Users\\A\\AppData\\Local\\Programs\\poe2-upgrade-checker';
  const p = U.plan({ platform: 'win32', packaged: true, execPath: `${dir}\\PoE Upgrade Checker.exe`, resources: `${dir}\\resources`, exists: () => true });
  const s = U.script(p, { platform: 'win32', pid: 1 });
  assert.ok(s.includes(`$_.Path.StartsWith('${dir}\\resources\\', 'OrdinalIgnoreCase')`), s);
  assert.ok(!s.includes('-like'));
});

test('uninstall: a downloaded update isn\'t installed as the app quits', async () => {
  let canceled = false;
  const C = { store: { settings: {}, save() {} }, applyLoginItem() {}, log() {}, updates: { cancelInstallOnQuit: () => { canceled = true; } } };
  const cp = require('child_process'); const spawn = cp.spawn;
  cp.spawn = () => ({ unref() {} });
  const realSet = global.setTimeout; global.setTimeout = () => 0;
  try {
    const f = feature('uninstall', C, { app: { isPackaged: false, getPath: () => path.join(os.tmpdir(), 'nothing-here'), quit() {} }, dialog: { showMessageBox: async () => ({ response: 0 }) } });
    const before = new Set(fs.readdirSync(os.tmpdir()));
    assert.strictEqual((await f.call('uninstall:run')).ok, true);
    for (const x of fs.readdirSync(os.tmpdir())) if (!before.has(x) && /^poe-upgrade-checker-uninstall-/.test(x)) fs.rmSync(path.join(os.tmpdir(), x));
  } finally { cp.spawn = spawn; global.setTimeout = realSet; }
  assert.strictEqual(canceled, true);
});

test('portable .exe: each start unpacks into its own folder', () => {
  // with the default, one folder per build: starting it a second time deletes the running copy's files
  // (electron-builder reads true, not false, as "a folder of its own")
  assert.strictEqual(require('../package.json').build.portable.unpackDirName, true);
});

// ---------- windows ----------
test('windows: a place on a monitor that is gone is not used', () => {
  const { onScreen } = require('../src/core/windowbounds');
  const one = [{ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }];
  assert.strictEqual(onScreen({ x: 2400, y: 100, width: 900, height: 700 }, one), false);
  assert.strictEqual(onScreen({ x: 200, y: 100, width: 900, height: 700 }, one), true);
  assert.strictEqual(onScreen({ x: 2400, y: 100 }, [...one, { workArea: { x: 1920, y: 0, width: 1920, height: 1040 } }]), true);
  assert.strictEqual(onScreen(null, one), false);
  assert.strictEqual(onScreen({ width: 900, height: 700 }, one), false);
});

// ---------- build import ----------
const RING = 'Rarity: RARE\nBuild Ring\nRuby Ring\nItem Level: 80\nImplicits: 0\n+40 to maximum Life\n+30% to Cold Resistance\n+12% to Fire Resistance';
const POB = `<?xml version="1.0" encoding="UTF-8"?>\n<PathOfBuilding2>\n<Build level="90" className="Witch" ascendClassName="None" targetVersion="0_1"/>\n<Items activeItemSet="1">\n<Item id="1">\n${RING}\n</Item>\n<ItemSet id="1"><Slot name="Ring 1" itemId="1"/></ItemSet>\n</Items>\n</PathOfBuilding2>`;
function buildSetup({ fetchGate, engineGate }) {
  const dir = tmpDir();
  const store = new Store(dir);
  const first = store.data.activeProfile;
  const second = store.createProfile('Other', false, 'poe2');
  store.switchProfile(first);
  const pobFile = (id) => path.join(dir, `${id || store.data.activeProfile}.xml`);
  const C = {
    store, UA: 'x', tg: () => 'poe2', G: () => ({ short: 'PoE2' }), log() {}, pobFile, guideFile: () => pobFile().replace('.xml', '.build'),
    pobXml: () => { try { return fs.readFileSync(pobFile(), 'utf8'); } catch (_) { return null; } },
    pobSync() {}, refreshAll() {}, notifySettings() {}, buildTrayMenu() {}, liveResists: () => null, RES_EL: {}, pobOn: () => !!engineGate,
    pobEngine: () => ({ ensureLoaded: async () => { await engineGate.promise; return { stats: {}, gearTypes: {} }; } }),
  };
  const net = { fetch: async () => { if (fetchGate) await fetchGate.promise; return { ok: true, text: async () => POB }; } };
  return { ...feature('build', C, { net, app: { getPath: () => dir } }), store, first, second, pobFile };
}

test('build import: switching character while pobb.in loads leaves the other character alone', async () => {
  const fetchGate = deferred();
  const s = buildSetup({ fetchGate });
  const run = s.call('pob:import', 'https://pobb.in/abcDEF123');
  await later();
  s.store.switchProfile(s.second);
  fetchGate.resolve();
  const r = await run;
  assert.strictEqual(r.ok, false);
  assert.match(r.error, /switched character/);
  assert.deepStrictEqual(s.store.equipped, {});
  assert.ok(!fs.existsSync(s.pobFile(s.second)));
});

test('build import: switching while Path of Building loads keeps the link on the right character', async () => {
  const engineGate = deferred();
  const s = buildSetup({ engineGate });
  const run = s.call('pob:import', 'https://pobb.in/abcDEF123');
  for (let i = 0; i < 10; i++) await later();
  s.store.switchProfile(s.second);
  engineGate.resolve();
  const r = await run;
  assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(s.store.buildSource(), null, 'the other character got the link');
  s.store.switchProfile(s.first);
  assert.strictEqual(s.store.buildSource().type, 'pobbin');
  assert.strictEqual(s.store.equipped['Ring 1'], undefined);
  assert.strictEqual(s.store.buildGear()['Ring 1'].name, 'Build Ring');
});

test('a Mobalytics page is imported only when it contains a pobb.in link', async () => {
  const dir = tmpDir();
  const store = new Store(dir);
  const pobFile = () => path.join(dir, `${store.data.activeProfile}.xml`);
  const C = {
    store, UA: 'x', tg: () => 'poe2', G: () => ({ short: 'PoE2' }), log() {}, pobFile, guideFile: () => pobFile().replace('.xml', '.build'),
    pobXml: () => { try { return fs.readFileSync(pobFile(), 'utf8'); } catch (_) { return null; } },
    pobSync() {}, refreshAll() {}, notifySettings() {}, buildTrayMenu() {}, liveResists: () => null, RES_EL: {}, pobOn: () => false,
    pobEngine: () => ({ ensureLoaded: async () => ({ stats: {}, gearTypes: {} }) }),
  };
  const net = { fetch: async (url) => ({
    ok: true,
    text: async () => (/pobb\.in/.test(url) ? POB : /blocked/.test(url) ? 'Just a moment challenge-platform' : 'Guide text https://pobb.in/abcDEF123 more text'),
  }) };
  const s = feature('build', C, { net, app: { getPath: () => dir } });
  const ok = await s.call('pob:import', 'https://mobalytics.gg/poe-2/builds/screamhearts-shadow-daggers-build-guide');
  assert.strictEqual(ok.ok, true, ok.error);
  assert.strictEqual(store.equipped['Ring 1'], undefined);
  assert.strictEqual(store.buildGear()['Ring 1'].name, 'Build Ring');
  const no = await s.call('pob:import', 'https://mobalytics.gg/poe-2/builds/blocked');
  assert.strictEqual(no.ok, false);
  assert.match(no.error, /cannot be read directly/);
});

// ---------- for sale ----------
const COPY = 'Item Class: Rings\nRarity: Rare\nGale Loop\nRuby Ring\n--------\nItem Level: 80\n--------\n+30% to Fire Resistance\n+40 to maximum Life\n+12% to Cold Resistance\n';
test('for sale: priced above the listings that were read is not "sold"', () => {
  const FS = require('../src/core/forsale');
  const mine = parseItem(COPY); const other = parseItem(COPY.replace('+40 to', '+50 to'));
  const cheap = [{ item: other, priceEx: 100, priceText: '100 ex' }];
  const st = FS.status(mine, cheap, true);
  assert.strictEqual(st.more, true);
  assert.doesNotMatch(FS.text(st, true), /sold/);
  assert.match(FS.text(st, true), /priced above them, or it's gone/);
  assert.match(FS.text(FS.status(mine, cheap, false), true), /sold, or taken down/);
  // your price in a currency without a rate: don't claim it's the cheapest
  const odd = FS.status(mine, [{ item: mine, priceEx: null, priceText: '3 mirror' }, ...cheap]);
  assert.doesNotMatch(FS.text(odd, true), /Cheapest like it: yours/);
});

// ---------- prices ----------
test('prices you type: 1,500 is fifteen hundred, 2,5 is two and a half', () => {
  const { parsePrice } = require('../src/core/rates');
  const o = { rates: { chaos: 2 }, divine: 300, poe1: false };
  assert.strictEqual(parsePrice('1,500 ex', o), 1500);
  assert.strictEqual(parsePrice('1,234,567', o), 1234567);
  assert.strictEqual(parsePrice('2,5 div', o), 750);
  assert.strictEqual(parsePrice('3 div', o), 900);
  assert.strictEqual(parsePrice('40c', o), 80);
  assert.strictEqual(parsePrice('40 chaos', { poe1: true }), 40);
  assert.strictEqual(parsePrice('lots', o), null);
});

test('sell note: never above poe.ninja\'s price, and close under it', () => {
  const { sellNote } = require('../src/core/ninja');
  const rate = 300;
  for (let d = 1; d < 40; d += 0.07) {
    const n = sellNote({ total: d * rate, totalDiv: d, unit: 'ex', stack: 1 });
    const inDiv = n.currency === 'divine' ? n.amount : n.amount / rate;
    assert.ok(inDiv <= d + 1e-9 && inDiv >= d * 0.9, `${d.toFixed(2)} div -> ${n.note}`);
  }
  assert.strictEqual(sellNote({ total: null, totalDiv: 1.32, unit: 'ex' }).note, '~price 1 divine');
});

test('poe.ninja down: the older prices are used more than once', async () => {
  let down = false; let asked = 0;
  const C = { getJson: async () => { asked++; if (down) throw new Error('503'); return { n: 1 }; }, log() {} };
  const { api } = feature('prices', C);
  const real = Date.now; let now = real();
  Date.now = () => now;
  try {
    assert.deepStrictEqual(await api.ninjaGet(['a']), { n: 1 });
    down = true; now += 30 * 60000;
    assert.deepStrictEqual(await api.ninjaGet(['a']), { n: 1 });
    assert.deepStrictEqual(await api.ninjaGet(['a']), { n: 1 });
    assert.strictEqual(asked, 2, 'not asked again straight away');
    now += 3 * 60000;
    assert.deepStrictEqual(await api.ninjaGet(['a']), { n: 1 });
    assert.strictEqual(asked, 3);
  } finally { Date.now = real; }
});

test('website relay: poe.ninja being down is not kept as "no prices for that league"', async () => {
  const had = globalThis.caches; const hadFetch = globalThis.fetch;
  const kept = [];
  globalThis.caches = { default: { match: async () => null, put: async (k) => { kept.push(k.url); } } };
  try {
    const w = (await import(require('url').pathToFileURL(path.join(__dirname, '..', 'worker', 'site-worker.js')).href)).default;
    const env = { RL_NINJA: { limit: async () => ({ success: true }) } };
    const go = async (answer) => { kept.length = 0; globalThis.fetch = async () => answer(); return w.fetch(new Request('https://poe2upgrade.com/ninja/poe2/exchange/all?league=Standard'), env, { waitUntil() {} }); };
    for (const down of [() => new Response('busy', { status: 503 }), () => new Response('slow down', { status: 429 }), () => new Response('<html>', { status: 200 }), () => { throw new Error('timeout'); }]) {
      const r = await go(down);
      assert.strictEqual(r.status, 502);
      assert.strictEqual(r.headers.get('cache-control'), 'no-store');
      assert.deepStrictEqual(kept, []);
    }
    const none = await go(() => new Response(JSON.stringify({ lines: [] }), { status: 200 }));
    assert.strictEqual(none.status, 200);
    assert.ok(kept.some((u) => /exchange\/all/.test(u)), 'a league poe.ninja does not know is still remembered');
  } finally { globalThis.caches = had; globalThis.fetch = hadFetch; }
});

// ---------- map check ----------
test('map check: a slow answer for one map does not land on the next', async () => {
  const gates = [deferred(), deferred()]; let n = 0; const sent = [];
  const settings = {};
  const C = {
    store: { settings, setSetting: (k, v) => { settings[k] = v; } }, tg: () => 'poe2', ninjaLib: { infoLinks: () => [] }, pobOn: () => true, log() {},
    popupSeq: 0, showResult() { C.popupSeq++; }, serialise: (r) => r, ninjaPrice: async () => null,
    popup: { isDestroyed: () => false, webContents: { send: (_c, r) => sent.push(r) } },
    pobEngine: () => ({ mapCheck: () => gates[n++].promise }),
  };
  const map = (life) => parseItem(`Item Class: Waystones\nRarity: Rare\nMap ${life}\nWaystone (Tier 15)\n--------\nItem Level: 80\n--------\nPlayers have ${life}% less Recovery Rate of Life and Energy Shield\n`);
  const f = feature('mapcheck', C);
  const a = map(20); const b = map(40);
  const mod = (it) => require('../src/core/mapcheck').modsOf(it)[0];
  f.api.showMapCard(a); f.api.showMapCard(b);
  gates[1].resolve({ before: { TotalEHP: 100 }, results: [{ text: mod(b), after: { TotalEHP: 90 } }] });
  await later();
  gates[0].resolve({ before: { TotalEHP: 100 }, results: [{ text: mod(a), after: { TotalEHP: 10 } }] });
  await later();
  sent.length = 0;
  await f.call('map:mark', 'some other mod', 'd');
  assert.strictEqual(sent.length, 1);
  assert.match(sent[0].check.rows[0].note, /-10%/);
  C.popupSeq++; sent.length = 0; // the popup shows another item now
  await f.call('map:mark', 'some other mod', 'w');
  assert.strictEqual(sent.length, 0);
});

// ---------- loot filter ----------
test('loot filter: a filter saved with Windows line ends or a BOM is not stacked', () => {
  const L = require('../src/core/lootfilter');
  const section = L.build([{ slot: 'Ring 1', cls: 'Rings', bases: ['Ruby Ring'] }], { game: 'poe2', when: '2026-12-23' });
  const own = 'Show\n\tClass "Currency"\n';
  const once = L.merge(section, own);
  for (const again of [once, once.replace(/\n/g, '\r\n'), '\ufeff' + once]) {
    const out = L.merge(section, again);
    assert.strictEqual(out.split('# PoE Upgrade Checker:').length, 2);
    assert.ok(!out.includes('\ufeff'));
  }
});

// ---------- saved searches, undo, where to spend ----------
test('alerts: a search saved from the history has no listings remembered as "seen none"', () => {
  const data = { savedSearches: [], searchHistory: [{ id: 'h1', title: 'Ring', searchKey: 'k', body: {}, game: 'poe2', total: 80, at: 1 }] };
  const f = feature('saved', { store: { data, settings: {}, save() {} }, inGame: (fn) => fn, tg: () => 'poe2', notifySettings() {} });
  f.call('history:save', 'h1');
  assert.strictEqual(data.savedSearches[0].lastIds, null); // [] made the first check announce all of them as new
});

test('undo of "save as equipped" never writes to another character', () => {
  const store = new Store(tmpDir());
  const first = store.data.activeProfile; const second = store.createProfile('Other', false, 'poe2');
  store.switchProfile(first);
  const C = new Proxy({ store, log() {}, tg: () => 'poe2', settingsWin: null, resultsWin: null, inGame: (fn) => fn }, { get: (o, k) => (k in o ? o[k] : () => {}) });
  const f = feature('gear', C, { app: { getPath: () => os.tmpdir() } });
  const old = parseItem(COPY); const now = parseItem(COPY.replace('Gale Loop', 'New Loop'));
  store.setEquipped('Ring 1', old);
  f.api.equipNow('Ring 1', now);
  store.switchProfile(second);
  assert.strictEqual(f.call('equip:undo'), false);
  assert.deepStrictEqual(store.equipped, {});
  store.switchProfile(first);
  f.api.equipNow('Ring 1', now);
  f.api.equipNow('Ring 1', old);
  assert.strictEqual(f.call('equip:undo'), true);
  assert.strictEqual(store.equipped['Ring 1'].name, 'New Loop');
});

test('where to spend: switching character stops the run and keeps the last good one', async () => {
  const store = new Store(tmpDir());
  const first = store.data.activeProfile; const second = store.createProfile('Other', false, 'poe2');
  store.switchProfile(first);
  let searches = 0; let onSearch = () => {};
  const base = {
    store, log() {}, tg: () => 'poe2', G: () => ({ id: 'poe2', baseShort: 'ex', base: 'exalted' }), inGame: (fn) => fn, sameGame: () => true, SWITCHED: () => ({ ok: false }),
    pobOn: () => true, trade: { budgetLabel: () => 'any' }, budgetNow: () => null, shownLeague: () => 'Standard', pickLeague: () => 'Standard', loadTradeData: async () => ({ index: {}, filters: null }), refreshDivineRate: async () => {},
    pobEngine: () => ({ ensureLoaded: async () => ({}), info: () => ({ sockets: [] }) }), resolveItem: () => null, liveResists: () => null, pobVerdict: require('../src/core/pobverdict'), ignoreRules: () => [], pobPriorities: () => ({}), notifySettings() {},
    pobSearch: async () => { searches++; return onSearch(); },
  };
  const f = feature('spend', new Proxy(base, { get: (o, k) => (k in o ? o[k] : () => null) }), { app: { getPath: () => tmpDir() } });
  onSearch = () => ({ ok: true, r: { total: 0, ids: [] }, ctx: {} });
  const good = await f.call('spend:run', true);
  assert.strictEqual(good.ok, true, good.error);
  // stopped by the trade site's limit: shown as stopped, and not reused as if it were complete
  onSearch = () => ({ ok: false, rateLimited: true, error: 'wait' });
  const limited = await f.call('spend:run', true);
  assert.strictEqual(limited.stopped, 'wait');
  onSearch = () => ({ ok: true, r: { total: 0, ids: [] }, ctx: {} });
  assert.ok(!(await f.call('spend:run', false)).reused);
  // another character while the first slot is searched
  searches = 0;
  onSearch = () => { store.switchProfile(second); return { ok: true, r: { total: 0, ids: [] }, ctx: {} }; };
  const moved = await f.call('spend:run', true);
  assert.strictEqual(moved.ok, false);
  assert.match(moved.error, /switched character/);
  assert.strictEqual(searches, 1, 'no more trade searches for a run nobody can use');
});
