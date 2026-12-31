'use strict';
// Levelling feedback (Dec 2026): the overall verdict next to a lost resistance, "Follow my level" with
// an unknown level, and a guide's early stages judged with the campaign's resistance penalty.
const test = require('node:test');
const assert = require('node:assert');
const V = require('../src/core/pobverdict');
const BP = require('../src/core/buildplanner');
const D = require('../src/core/buildplanner-data.json');
const { myLevel } = require('../src/core/mylevel');

// levelling: lightning and cold under the cap. The new belt swaps 9% lightning for 22% cold.
const before = {
  FullDPS: 1000, TotalEHP: 5000,
  FireResist: 40, FireResistMax: 75, ColdResist: 10, ColdResistMax: 75,
  LightningResist: 30, LightningResistMax: 75, ChaosResist: 0, ChaosResistMax: 75,
};
const after = { ...before, ColdResist: 32, LightningResist: 21, TotalEHP: 5300 };

test('a lost resistance is the verdict by default', () => {
  const j = V.judge(before, after);
  assert.strictEqual(j.verdict, 'resloss');
  assert.strictEqual(j.resVerdict, true);
  assert.strictEqual(j.resGain, 13);
});

test('with "lost resistance decides the verdict" off, the overall verdict stays and the loss is a warning', () => {
  const j = V.judge(before, after, { priorities: { resVerdict: false } });
  assert.strictEqual(j.verdict, 'risky'); // UPGRADE, BUT…
  assert.ok(j.score > 0);
  assert.strictEqual(j.resLoss.length, 1);
  assert.ok(j.breaks.some((b) => /Lightning res goes further under the cap/.test(b)));
  // a net loss is still a downgrade
  const worse = V.judge(before, { ...before, LightningResist: 5 }, { priorities: { resVerdict: false } });
  assert.strictEqual(worse.verdict, 'downgrade');
  // losing your damage still beats it
  const dmg = V.judge(before, { ...after, FullDPS: 800 }, { priorities: { resVerdict: false } });
  assert.strictEqual(dmg.verdict, 'dmgloss');
});

test('PoE2 resistance penalty by level: none in Act 1, -10% an act, -60% in the endgame', () => {
  assert.deepStrictEqual([1, 13, 14, 28, 29, 41, 50, 60, 64, 65, 100].map(BP.resPenalty), [0, 0, -10, -10, -20, -30, -40, -50, -50, -60, -60]);
});

test('a guide build is made at your level, with that level\'s resistance penalty', () => {
  const ids = Object.keys(D.passives);
  const b = BP.parse(JSON.stringify({ name: 'G', ascendancy: 'Sorceress3', passives: [ids[0], { id: ids[1], level_interval: [1, 40] }, { id: ids[2], level_interval: [41, 100] }] }));
  const early = BP.toPob(b, { level: 20 });
  assert.match(early.xml, /<Build level="20" /);
  assert.match(early.xml, /<Input name="resistancePenalty" number="-10"\/>/);
  assert.strictEqual(early.report.resPenalty, -10);
  assert.match(BP.toPob(b, { level: 90 }).xml, /<Input name="resistancePenalty" number="-60"\/>/);
});

test('your level: the linked character\'s log level, else the typed one, else the latest level-up', () => {
  const seen = { Noofy: { level: 22, at: 2 }, OldAlt: { level: 90, at: 1 } };
  assert.deepStrictEqual(myLevel({ seen, gameChar: 'noofy', leveling: { on: true, level: 15 } }), { level: 22, from: 'log', name: 'Noofy' });
  assert.deepStrictEqual(myLevel({ seen, routeChar: 'OldAlt' }), { level: 90, from: 'log', name: 'OldAlt' });
  // linked to a character the log hasn't shown: the typed level, never another character's
  assert.deepStrictEqual(myLevel({ seen, gameChar: 'Someone', leveling: { on: true, level: 15 } }), { level: 15, from: 'typed', name: null });
  assert.strictEqual(myLevel({ seen, gameChar: 'Someone' }), null);
  assert.deepStrictEqual(myLevel({ seen }), { level: 22, from: 'log-latest', name: 'Noofy' });
  assert.strictEqual(myLevel({}), null);
  // levelling mode off: its old level doesn't count
  assert.strictEqual(myLevel({ leveling: { on: false, level: 30 } }), null);
});

test('PoE2 resistance penalty from campaign area code', () => {
  assert.strictEqual(BP.resPenaltyForArea('G1_1'), 0);
  assert.strictEqual(BP.resPenaltyForArea('G2_town'), -10);
  assert.strictEqual(BP.resPenaltyForArea('G3_town'), -20);
  assert.strictEqual(BP.resPenaltyForArea('G4_town'), -30);
  assert.strictEqual(BP.resPenaltyForArea('G5_1'), -40);
  assert.strictEqual(BP.resPenaltyForArea('G6_town'), -50);
  assert.strictEqual(BP.resPenaltyForArea('Conquerors_Karui_Offence'), null);
  assert.strictEqual(BP.resPenaltyForArea(''), null);
});

test('a guide build honours an explicit resistance penalty override', () => {
  const ids = Object.keys(D.passives);
  const b = BP.parse(JSON.stringify({ name: 'G', ascendancy: 'Sorceress3', passives: [ids[0]] }));
  const overridden = BP.toPob(b, { level: 53, resPenalty: -30 });
  assert.match(overridden.xml, /<Input name="resistancePenalty" number="-30"\/>/);
  assert.strictEqual(overridden.report.resPenalty, -30);
  const fallback = BP.toPob(b, { level: 53 });
  assert.match(fallback.xml, /<Input name="resistancePenalty" number="-40"\/>/);
  assert.strictEqual(fallback.report.resPenalty, -40);
});
