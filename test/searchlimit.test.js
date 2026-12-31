'use strict';
const test = require('node:test');
const assert = require('node:assert');
const L = require('../src/core/searchlimit');
const RULES = '5:10:60,15:60:300,30:300:1800,600:21600:3600';
const rules = L.parseRules(RULES);
const now = 1e12;

test('search limit: searches from hours ago don\'t block the next one', () => {
  const log = [now];
  L.topUp(log, RULES, '1:10:0,1:60:0,1:300:0,96:21600:0', now);
  assert.equal(log.length, 96);
  assert.equal(L.waitFor(log, rules, now + 1000), 0);
  assert.equal(L.waitFor(log, rules, now + 46000), 0); // was 255 s
});

test('search limit: recent searches made elsewhere still count', () => {
  const log = [now];
  L.topUp(log, RULES, '4:10:0,4:60:0,4:300:0,4:21600:0', now);
  assert.equal(L.waitFor(log, rules, now), 10250);
  const busy = [now];
  L.topUp(busy, RULES, '1:10:0,1:60:0,29:300:0,29:21600:0', now);
  // at least 60 s old: a slot frees when they pass 300 s
  assert.equal(L.waitFor(busy, rules, now), 240250);
});

test('search limit: reading the same counts again adds nothing', () => {
  const log = [now];
  const st = '1:10:0,3:60:0,8:300:0,40:21600:0';
  L.topUp(log, RULES, st, now);
  const n = log.length;
  L.topUp(log, RULES, st, now);
  assert.equal(log.length, n);
});

test('search limit: a block the site reports is passed on, and the 6-hour rule is kept', () => {
  assert.equal(L.topUp([], RULES, '5:10:0,15:60:0,30:300:900,40:21600:0', now), 900000);
  const log = [];
  L.topUp(log, RULES, '0:10:0,0:60:0,0:300:0,599:21600:0', now);
  assert.ok(L.waitFor(log, rules, now) > 0);
  assert.equal(L.topUp([], null, null, now), 0);
});
