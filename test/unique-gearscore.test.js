'use strict';

// Uniques get a gear score from their plain stats (life, resistances, ...), like rares, so they get a
// verdict and rank in trade results when no Path of Building build is linked. Their special effects
// aren't in the score: the result is flagged unique so the UI can say so.
const test = require('node:test');
const assert = require('node:assert');
const { parseItem } = require('../src/core/parser');
const { gearScore } = require('../src/core/gearscore');

const belt = (rarity, mods) => parseItem(`Item Class: Belts\nRarity: ${rarity}\n${rarity === 'Rare' ? 'Doom Cord\n' : 'Some Unique\n'}Heavy Belt\n--------\nItem Level: 60\n--------\n${mods.join('\n')}`);
const MODS = ['+80 to maximum Life', '+30% to Fire Resistance', '+30% to Cold Resistance'];

test('a unique gets a gear score from its stats', () => {
  const g = gearScore(belt('Unique', MODS));
  assert.ok(g && Number.isFinite(g.score) && g.score > 0, JSON.stringify(g && g.score));
  assert.equal(g.unique, true);
  assert.notEqual(g.grade, '–');
  assert.ok(g.contributions.some((c) => c.label === 'Life'));
});

test('a unique scores the same as a rare with the same stats, and lists nothing missing', () => {
  const u = gearScore(belt('Unique', MODS));
  const r = gearScore(belt('Rare', MODS));
  assert.equal(u.score, r.score);
  assert.equal(r.unique, undefined);
  assert.deepStrictEqual(u.missing, []); // its mods are fixed: nothing to look for
});

test('a better unique scores higher than a weaker one', () => {
  const weak = gearScore(belt('Unique', ['+20 to maximum Life']));
  const strong = gearScore(belt('Unique', MODS));
  assert.ok(strong.score > weak.score, `${strong.score} > ${weak.score}`);
});
