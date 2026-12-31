'use strict';

// Levelling budgets below 1 exalt: Regal, Augmentation and Transmutation (PoE2), asked for on Discord.
const test = require('node:test');
const assert = require('node:assert');
const T = require('../src/core/trade');
const { formatPrice } = require('../src/core/listing');

test('PoE2 cheap currencies search listings priced in them', () => {
  assert.deepStrictEqual(T.priceFilter({ max: 3, currency: 'regal' }, 'poe2'), { max: 3, option: 'regal' });
  assert.deepStrictEqual(T.priceFilter({ max: 5, currency: 'aug' }, 'poe2'), { max: 5, option: 'aug' });
  assert.deepStrictEqual(T.priceFilter({ min: 2, max: 1, currency: 'transmute' }, 'poe2'), { min: 1, max: 2, option: 'transmute' });
  // a divine rate doesn't turn a cheap budget into exalts
  assert.deepStrictEqual(T.priceFilter({ max: 1, currency: 'regal', divineRate: 60 }, 'poe2'), { max: 1, option: 'regal' });
});

test('cheap currency budgets go into the search and the label', () => {
  const body = T.applyBudget({ query: {} }, { max: 4, currency: 'aug', maxLevel: 20 }, 'poe2');
  assert.deepStrictEqual(body.query.filters.trade_filters.filters.price, { max: 4, option: 'aug' });
  assert.strictEqual(body.query.filters.req_filters.filters.lvl.max, 20);
  assert.strictEqual(T.budgetLabel({ max: 4, currency: 'aug', maxLevel: 20 }, 'poe2'), '≤ 4 aug (aug listings only) · lvl ≤ 20');
});

test('PoE1 counts a budget left on a PoE2-only currency in chaos', () => {
  assert.deepStrictEqual(T.priceFilter({ max: 3, currency: 'regal' }, 'poe1'), { max: 3 });
  assert.strictEqual(T.budgetLabel({ max: 3, currency: 'transmute' }, 'poe1'), '≤ 3 chaos');
});

test('listings priced in augs and transmutes read short', () => {
  assert.strictEqual(formatPrice({ amount: 3, currency: 'aug' }), '3 aug');
  assert.strictEqual(formatPrice({ amount: 1, currency: 'transmute' }), '1 transmute');
});

test('existing budgets are unchanged', () => {
  assert.deepStrictEqual(T.priceFilter({ max: 1.5, currency: 'divine', divineRate: 700 }, 'poe2'), { max: 1050, option: 'exalted' });
  assert.deepStrictEqual(T.priceFilter({ max: 500, currency: 'exalted' }, 'poe2'), { max: 500, option: 'exalted' });
  assert.deepStrictEqual(T.priceFilter({ max: 300, currency: 'chaos' }, 'poe1'), { max: 300 });
});
