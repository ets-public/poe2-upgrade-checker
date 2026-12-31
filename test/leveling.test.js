'use strict';
const test = require('node:test');
const assert = require('node:assert');
const L = require('../src/core/leveling');

test('levelling penalty: act from the area id, maps and 65+ are the endgame', () => {
  assert.strictEqual(L.penaltyOfArea('G1_town'), 0);
  assert.strictEqual(L.penaltyOfArea('g3_10'), -20);
  assert.strictEqual(L.penaltyOfArea('G6_2'), -50);
  assert.strictEqual(L.penaltyOfArea('MapBluff', 70), -60);
  assert.strictEqual(L.penaltyOfArea('SomeLeagueZone', 66), -60);
  assert.strictEqual(L.penaltyOfArea('HideoutFelled', 1), null);
  assert.strictEqual(L.penaltyOfArea(''), null);
});

test('levelling penalty: written into the active config set, kept when the build has one', () => {
  const two = '<PathOfBuilding2><Config activeConfigSet="2"><ConfigSet id="1"><Input name="a" boolean="true"/></ConfigSet><ConfigSet id="2"><Input name="b" boolean="true"/></ConfigSet></Config></PathOfBuilding2>';
  const out = L.withResPenalty(two, -20);
  assert.match(out, /<ConfigSet id="2"><Input name="resistancePenalty" number="-20"\/>/);
  assert.doesNotMatch(out, /<ConfigSet id="1"><Input name="resistancePenalty"/);
  assert.ok(L.hasResPenalty(out));
  assert.ok(!L.hasResPenalty(two));
  assert.match(L.withResPenalty('<PathOfBuilding2><Config/></PathOfBuilding2>', 0), /<Config><Input name="resistancePenalty" number="0"\/><\/Config>/);
  assert.match(L.withResPenalty('<PathOfBuilding2><Build/></PathOfBuilding2>', -10), /<Config><Input name="resistancePenalty" number="-10"\/><\/Config><\/PathOfBuilding2>$/);
  assert.strictEqual(L.withResPenalty(two, null), two);
  assert.strictEqual(L.withResPenalty(two, -15), two);
});
