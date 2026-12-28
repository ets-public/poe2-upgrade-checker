'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { tradeBodyFromPob } = require('../src/core/pobquery');

const inner = {
  filters: { type_filters: { filters: { category: { option: 'jewel' } } } },
  stats: [{ type: 'weight', value: { min: 10 }, filters: [{ id: 'explicit.stat_1', value: { weight: 2 } }] }],
  status: [],
};

test('Path of Building\'s inner trade query becomes a full search body', () => {
  const body = tradeBodyFromPob(inner);
  assert.equal(body.query.stats[0].type, 'weight');
  assert.equal(body.query.stats[0].filters[0].id, 'explicit.stat_1');
  assert.deepEqual(body.query.status, { option: 'available' });
  assert.deepEqual(body.sort, { 'statgroup.0': 'desc' });
  assert.equal(body.query.filters.type_filters.filters.category.option, 'jewel');
});

test('an older full trade body is kept', () => {
  const body = tradeBodyFromPob({
    query: { stats: inner.stats, filters: inner.filters, status: { option: 'online' } },
    sort: { price: 'asc' },
  });
  assert.deepEqual(body.query.status, { option: 'online' });
  assert.deepEqual(body.sort, { price: 'asc' });
});

test('a query without stats is refused', () => {
  assert.equal(tradeBodyFromPob({ filters: {} }), null);
  assert.equal(tradeBodyFromPob('not json'), null);
});
