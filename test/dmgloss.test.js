'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { losesDamage } = require('../src/core/dmgloss');

test('losesDamage: any drop in Path of Building\'s DPS counts', () => {
  assert.strictEqual(losesDamage({ verdict: 'upgrade', pob: { dps: { pct: -0.4 } } }), true);
  assert.strictEqual(losesDamage({ verdict: 'dmgloss', pob: { dps: { pct: -12 } } }), true);
  assert.strictEqual(losesDamage({ verdict: 'dmgloss' }), true);
});

test('losesDamage: no change, a gain or no verdict yet is no loss', () => {
  assert.strictEqual(losesDamage({ verdict: 'upgrade', pob: { dps: { pct: 0 } } }), false);
  assert.strictEqual(losesDamage({ verdict: 'upgrade', pob: { dps: { pct: 3.2 } } }), false);
  assert.strictEqual(losesDamage({ verdict: 'upgrade', pob: { dps: { pct: null } } }), false);
  assert.strictEqual(losesDamage({ verdict: 'upgrade' }), false); // gear score only: PoB hasn't judged it
  assert.strictEqual(losesDamage({ verdict: 'worse', pob: { noDamage: true, dps: { pct: -50 } } }), false);
  assert.strictEqual(losesDamage(null), false);
});
