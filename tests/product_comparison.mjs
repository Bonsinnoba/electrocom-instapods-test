import assert from 'node:assert/strict';
import { comparisonDetails, comparisonRows } from '../storefront/src/utils/productComparison.js';

const now = Date.parse('2026-11-28T12:00:00Z');
const active = comparisonDetails({ price: 100, discount_percent: 20, sale_ends_at: '2026-12-01', stock_quantity: 5 }, now);
const expired = comparisonDetails({ price: 100, discount_percent: 20, sale_ends_at: '2026-11-01' }, now);
assert.equal(active.effectivePrice, 80);
assert.equal(expired.effectivePrice, 100);
assert.equal(expired.discount, 0);
assert.equal(comparisonDetails({ price: 100, discount_percent: 20, sale_ends_at: 'invalid' }, now).effectivePrice, 100);
assert.equal(comparisonDetails({ price: 0, discount_percent: 20 }, now).effectivePrice, 0);
assert.equal(comparisonDetails({ stock_quantity: 0 }).unavailable, true);
assert.equal(comparisonDetails({ stock_quantity: 20, status: 'out_of_stock' }).unavailable, true);
assert.equal(comparisonDetails({}).stock, null);

const a = comparisonDetails({ price: 10, specs: { Voltage: '5V', Interface: 'USB' } });
const b = comparisonDetails({ price: 20, specs: '{"voltage":"12V","Interface":"USB","Channels":2}' });
const rows = comparisonRows([a, b], price => `GHS ${price.toFixed(2)}`);
assert.deepEqual(rows.find(row => row.key === 'spec:voltage').values, ['5V', '12V']);
assert.equal(rows.find(row => row.key === 'spec:voltage').different, true);
assert.equal(rows.find(row => row.key === 'spec:interface').different, false);
assert.deepEqual(rows.find(row => row.key === 'spec:channels').values, ['—', '2']);
assert.equal(comparisonDetails({ specs: 'broken JSON' }).specs.size, 0);
console.log('PASS comparison pricing, sale expiry, availability, specification alignment and difference detection.');
