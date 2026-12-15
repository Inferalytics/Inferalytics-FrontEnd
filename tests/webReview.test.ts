import test from 'node:test';
import assert from 'node:assert/strict';
import { looksWrong, rejected, webValues } from '../src/lib/webReview.ts';

const design = (cells: object) => ({
  periods: [{ key: 'FY2023', label: '2023', projected: false }, { key: 'FY2024', label: '2024', projected: false }, { key: 'FY2025', label: '2025', projected: true }],
  dimensions: [{ id: 'h', name: 'Hospital Care', unit: '$B', kind: 'input' }, { id: 'p', name: 'Prescription Drugs', unit: '$B', kind: 'input' }, { id: 'u', name: 'Typed', unit: '', kind: 'input' }, { id: 't', name: 'Total', unit: '$B', kind: 'derived' }],
  cells,
}) as never;
const before = design({ h: { FY2024: { value: 1520, status: 'estimated' } }, p: { FY2024: { value: 490, status: 'estimated' } }, u: { FY2024: { value: 1, status: 'user' } } });

test('web values are listed next to the old ones, and far-off ones are not ticked', () => {
  const now = design({ h: { FY2024: { value: 12, status: 'web', source_url: 'https://x.org/a', source_name: 'Survey' } }, p: { FY2024: { value: 490, status: 'estimated' } } });
  const list = webValues(before, now, [{ metric: 'prescription drugs', value: 450, source: 'Report' }, { metric: 'Typed', value: 9, source: 'Report' }]);
  assert.deepEqual(list.map(v => [v.name, v.periodLabel, v.before, v.value, v.source, v.url, v.use]), [
    ['Hospital Care', '2024', 1520, 12, 'Survey', 'https://x.org/a', false],
    ['Prescription Drugs', '2024', 490, 450, 'Report', null, true],
  ]);
  assert.deepEqual(rejected(list), [{ dimension: 'h', period: 'FY2024', value: 1520 }]);
});

test('only web links are opened', () => {
  const now = design({ h: { FY2024: { value: 1500, status: 'web', source_url: 'javascript:alert(1)' } } });
  assert.equal(webValues(before, now, [])[0].url, null);
});

test('far off means more than three times higher or lower', () => {
  assert.equal(looksWrong(100, 301), true);
  assert.equal(looksWrong(100, 30), true);
  assert.equal(looksWrong(100, 120), false);
  assert.equal(looksWrong(null, 5), false);
});

test('confidence comes from the written cell, else from what the lookup reported', () => {
  const now = design({ h: { FY2024: { value: 1500, status: 'web', confidence: 0.7 } }, p: { FY2024: { value: 490, status: 'estimated' } } });
  const list = webValues(before, now, [{ metric: 'Prescription Drugs', value: 470, source: 'Report', confidence: 0.5 }]);
  assert.deepEqual(list.map(v => [v.name, v.confidence]), [['Hospital Care', 0.7], ['Prescription Drugs', 0.5]]);
  assert.equal(webValues(before, now, [{ metric: 'Prescription Drugs', value: 470, source: 'Report' }])[1].confidence, null);
});
