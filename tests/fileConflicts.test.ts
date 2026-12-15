import test from 'node:test';
import assert from 'node:assert/strict';
import { typedConflicts } from '../src/lib/fileConflicts.ts';

const design = {
  periods: [{ key: 'FY2023', label: '2023' }, { key: 'FY2024', label: '2024' }],
  dimensions: [{ id: 'b', name: 'Bikes', kind: 'input' }, { id: 't', name: 'Total', kind: 'derived' }],
  cells: { b: { FY2023: { value: 5, status: 'user' }, FY2024: { value: 6, status: 'estimated' } }, t: { FY2023: { value: 5, status: 'derived' } } },
} as never;

test('only typed values that differ are reported, in wide and long files', () => {
  assert.deepEqual(typedConflicts(design, [{ 2023: '7', 2024: '9', Product: 'bikes' }, { 2023: '8', Product: 'Total' }]), [{ dimension: 'b', period: 'FY2023', value: 7 }]);
  assert.deepEqual(typedConflicts(design, [{ Product: 'Bikes', Year: 'FY2023', Sales: '$1,200' }]), [{ dimension: 'b', period: 'FY2023', value: 1200 }]);
  assert.deepEqual(typedConflicts(design, [{ Product: 'Bikes', 2023: '5' }]), []);
  assert.deepEqual(typedConflicts(design, [{ Other: 'x', 2023: '5' }]), []);
});
