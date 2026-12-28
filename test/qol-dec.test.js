'use strict';
// QOL pass (2026-12): update from the popup, Path of Building errors in plain words, a first-check
// reminder, the Currency exchange page and its whole-number rates.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const pobHelp = require('../src/core/pobhelp');
const watch = require('../src/core/gamewatch');
const ex = require('../src/core/exchange');

test('pobhelp: a build from a newer patch offers the downloaded update first', () => {
  const h = pobHelp.explain('Unknown ascendancy "Shadow2"', { state: 'ready', version: '0.5.11' });
  assert.strictEqual(h.kind, 'newer');
  assert.deepStrictEqual(h.actions.map((a) => a.id), ['restart', 'reimport']);
  assert.match(h.actions[0].label, /0\.5\.11/);
});
test('pobhelp: without an update a newer-patch build says so and offers a re-import', () => {
  const h = pobHelp.explain('Unknown ascendancy "Shadow2"', { state: 'latest' });
  assert.deepStrictEqual(h.actions.map((a) => a.id), ['reimport']);
  assert.match(h.text, /newer game patch/);
});
test('pobhelp: a portable build with a newer release gets a link to it', () => {
  const h = pobHelp.explain('Path of Building failed to start: exit 1', { state: 'portable', newer: { version: '0.5.11', url: 'https://github.com/x' } });
  assert.strictEqual(h.kind, 'start');
  assert.deepStrictEqual(h.actions.map((a) => a.id), ['release', 'retry', 'log']);
});
test('pobhelp: a build that will not load offers re-import and retry', () => {
  const h = pobHelp.explain('Path of Building could not load the build.', null);
  assert.strictEqual(h.kind, 'load');
  assert.deepStrictEqual(h.actions.map((a) => a.id), ['reimport', 'retry']);
});
test('pobhelp: one item it could not read is not an app problem', () => {
  assert.strictEqual(pobHelp.explain('Path of Building could not read this item.', { state: 'ready', version: '1.0.0' }), null);
  assert.strictEqual(pobHelp.explain('', null), null);
});

test('gamewatch: reads tasklist and /proc names', () => {
  assert.strictEqual(watch.inTasklist('"PathOfExileSteam.exe","1234","Console","1","2,000,000 K"\r\n'), true);
  assert.strictEqual(watch.inTasklist('INFO: No tasks are running which match the specified criteria.'), false);
  assert.strictEqual(watch.inProcNames(['bash\n', 'PathOfExile.exe\n']), true);
  assert.strictEqual(watch.inProcNames(['steam', 'electron']), false);
});
test('gamewatch: restarts only when ready, allowed, closed twice and not in use', () => {
  const ok = { state: 'ready', enabled: undefined, offChecks: 2, busy: false };
  assert.strictEqual(watch.shouldRestart(ok), true);
  assert.strictEqual(watch.shouldRestart({ ...ok, enabled: false }), false);
  assert.strictEqual(watch.shouldRestart({ ...ok, offChecks: 1 }), false);
  assert.strictEqual(watch.shouldRestart({ ...ok, busy: true }), false);
  assert.strictEqual(watch.shouldRestart({ ...ok, state: 'downloading' }), false);
});
test('gamewatch: the first-check reminder stops after a check, or three reminders', () => {
  const s = { gameRunning: true, wizardDone: true, checked: false, hotkeyOk: true, nudgedThisRun: false, nudges: 0, paused: false };
  assert.strictEqual(watch.shouldNudge(s), true);
  assert.strictEqual(watch.shouldNudge({ ...s, checked: true }), false);
  assert.strictEqual(watch.shouldNudge({ ...s, nudges: 3 }), false);
  assert.strictEqual(watch.shouldNudge({ ...s, nudgedThisRun: true }), false);
  assert.strictEqual(watch.shouldNudge({ ...s, wizardDone: false }), false);
  assert.strictEqual(watch.shouldNudge({ ...s, hotkeyOk: false }), false);
});

test('exchange: whole-number rates close to the market', () => {
  assert.deepStrictEqual(ex.wholeRatio(287.4), { want: 1, have: 287, off: 0.1 });
  const r = ex.wholeRatio(3.5);
  assert.deepStrictEqual([r.want, r.have], [2, 7]);
  assert.strictEqual(ex.wholeRatio(0), null);
  assert.strictEqual(ex.wholeRatio(NaN), null);
});
test('exchange: hints against divines, the base currency, or many for one', () => {
  assert.strictEqual(ex.tradeHint({ name: 'Mirror of Kalandra', each: 90000, eachDiv: 310.4 }, 'Exalted Orb').text, '1 × Mirror of Kalandra ↔ 310 × Divine Orb');
  assert.strictEqual(ex.tradeHint({ name: 'Divine Orb', each: 287, eachDiv: 1 }, 'Exalted Orb').text, '1 × Divine Orb ↔ 287 × Exalted Orb');
  assert.strictEqual(ex.tradeHint({ name: 'Chaos Orb', each: 0.04, eachDiv: 0.0001 }, 'Exalted Orb').text, '25 × Chaos Orb ↔ 1 × Exalted Orb');
  assert.strictEqual(ex.tradeHint({ name: 'Exalted Orb', each: 1, eachDiv: 0.003 }, 'Exalted Orb'), null);
  assert.strictEqual(ex.baseNameOf('chaos'), 'Chaos Orb');
});
test('exchange: the page table from a poe.ninja exchange answer, most traded first, filtered', () => {
  const ans = {
    core: { primary: 'exalted', rates: { divine: 1 / 300 }, items: [{ id: 'exalted', name: 'Exalted Orb' }] },
    items: [{ id: 'divine', name: 'Divine Orb', category: 'Currency' }, { id: 'annul', name: 'Orb of Annulment', category: 'Currency' }, { id: 'ess', name: 'Greater Essence of Haste', category: 'Essences' }],
    lines: [{ id: 'divine', primaryValue: 300, volumePrimaryValue: 90000 }, { id: 'annul', primaryValue: 7.3, volumePrimaryValue: 5000 }, { id: 'ess', primaryValue: 0.5, volumePrimaryValue: 10 }],
  };
  const rows = ex.table([ans], { base: 'exalted' });
  assert.deepStrictEqual(rows.map((r) => r.name), ['Divine Orb', 'Orb of Annulment', 'Greater Essence of Haste']);
  assert.strictEqual(rows[1].hint.text, '3 × Orb of Annulment ↔ 22 × Exalted Orb');
  assert.strictEqual(rows[2].hint.text, '2 × Greater Essence of Haste ↔ 1 × Exalted Orb');
  assert.deepStrictEqual(ex.table([ans], { base: 'exalted' }, { filter: 'essence' }).map((r) => r.name), ['Greater Essence of Haste']);
  assert.strictEqual(ex.convertAmount(600, rows[0] && { each: 1 }, rows[0]), 2);
});

test('the popup offers fixes and updates, the page and setting are wired', () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  assert.match(read('src/ui/popup.js'), /pobHelp/);
  assert.match(read('src/ui/popup.js'), /updateInstall/);
  assert.match(read('src/features/popup.js'), /pobHelp\.explain/);
  assert.match(read('src/ui/settings.html'), /id="tab-recommend"/);
  assert.match(read('src/ui/settings.html'), />Build</);
  assert.match(read('src/ui/settings.html'), /settings-recommend\.js/);
  assert.doesNotMatch(read('src/ui/settings.html'), /judged against the build item/);
  assert.match(read('src/ui/settings.js'), /#slots \.mods-line/);
  assert.match(read('src/ui/settings-recommend.js'), /td class="status"/);
  assert.doesNotMatch(read('src/ui/css/pages.css'), /tr\.ahead td \{ opacity/);
  assert.match(read('src/ui/settings.html'), /id="tab-exchange"/);
  assert.match(read('src/ui/settings.html'), /settings-exchange\.js/);
  assert.match(read('src/ui/settings.html'), /id="autoRestartUpdate"/);
  assert.ok(require('../src/core/settable').settable('autoRestartUpdate'));
  assert.match(read('src/main.js'), /gameWatch\.start\(\)/);
});
