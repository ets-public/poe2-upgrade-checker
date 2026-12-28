'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { placeJewels, jewelChoices } = require('../src/core/jewelsockets');

const sockets = [
  { slot: 'Jewel 10', label: 'Socket #1', jewel: null },
  { slot: 'Jewel 20', label: 'Socket #2', jewel: 'Build Jewel' },
  { slot: 'Jewel 30', label: 'Socket #3', jewel: null },
];

test('copied jewels fill empty sockets first and a build jewel you did not copy stays', () => {
  const placed = placeJewels(sockets, [
    { slot: 'Jewel 1', name: 'Cataclysm Shine', text: 'cataclysm' },
    { slot: 'Jewel 2', name: 'Vivid Splinter', text: 'vivid' },
  ]);
  assert.deepEqual(placed, [
    { slot: 'Jewel 10', text: 'cataclysm' },
    { slot: 'Jewel 30', text: 'vivid' },
  ]);
});

test('with no empty socket left, a copied jewel takes the place of a build jewel', () => {
  const placed = placeJewels(sockets, [
    { slot: 'Jewel 1', name: 'A', text: 'a' }, { slot: 'Jewel 2', name: 'B', text: 'b' }, { slot: 'Jewel 3', name: 'C', text: 'c' },
  ]);
  assert.deepEqual(placed, [{ slot: 'Jewel 10', text: 'a' }, { slot: 'Jewel 30', text: 'b' }, { slot: 'Jewel 20', text: 'c' }]);
});

test('a copied jewel stays in the socket that already holds it', () => {
  const placed = placeJewels(
    [{ slot: 'Jewel 10', jewel: null }, { slot: 'Jewel 20', jewel: 'Vivid Splinter' }],
    [{ slot: 'Jewel 1', name: 'Vivid Splinter', text: 'vivid' }],
  );
  assert.deepEqual(placed, [{ slot: 'Jewel 20', text: 'vivid' }]);
});

test('an upgrade search for a worn jewel compares with that jewel, not an empty socket', () => {
  const multi = [
    { label: 'Socket #1', replacing: 'Cataclysm Shine' },
    { label: 'Socket #2', replacing: 'Vivid Splinter' },
    { label: 'Socket #3', replacing: null },
  ];
  assert.deepEqual(jewelChoices(multi, { replace: 'Cataclysm Shine' }).map((m) => m.label), ['Socket #1']);
  assert.deepEqual(jewelChoices(multi, {}).map((m) => m.label), ['Socket #1', 'Socket #2']);
  assert.deepEqual(jewelChoices(multi, { replace: 'Cataclysm Shine', allowEmpty: true }).map((m) => m.label), ['Socket #1', 'Socket #2', 'Socket #3']);
});

test('with no jewel in any socket, the empty socket is the comparison', () => {
  const multi = [{ label: 'Socket #1', replacing: null }, { label: 'Socket #2', replacing: null }];
  assert.equal(jewelChoices(multi, { replace: 'Cataclysm Shine' }).length, 2);
});
