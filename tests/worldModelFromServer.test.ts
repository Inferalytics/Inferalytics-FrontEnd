import test from 'node:test';
import assert from 'node:assert/strict';
import { normaliseTree, worldModelFromServer } from '../src/lib/worldModelFromServer.ts';
import { parsePeriod, periodsAfter, periodLabel, periodRange, periodsBetween, sortPeriods } from '../src/lib/periods.ts';
import type { StoredOptimizationScenario } from '../src/types/api.ts';

const row = (Dimension: string, Group: string, Period: string, Value: number, source = 'file') =>
  ({ Dimension, Group, Period, Value, _source_type: source, _source_name: 'actuals.csv' });
const records = [
  row('Rent', 'Costs', 'FY2023', 100), row('Rent', 'Costs', 'FY2024', 100),
  row('Sales', 'Income', 'FY2023', 300, 'estimated'), row('Sales', 'Income', 'FY2024', 500),
];
const scenario = (n: number, final: number, over: Partial<StoredOptimizationScenario> = {}): StoredOptimizationScenario => ({
  scenario_number: n, scenario_label: `S${n}`, scenario_type: 'optimization', target_egr: 1.1, target_egr_percentage: '+10.00%',
  final_egr: final, final_egr_percentage: '+10.00%', gap_from_target: 0, converged: true, iterations: 5, fixed_indices_count: 2,
  parameters: { growth_strategy: 'leader_led' }, created_at: '', ...over,
});
const run = { optimized_vector: [100, 100, 340, 560], iterations: 5, target_egr: 1.1, final_egr: 1.1, converged: 1 as const, convergence_error: 0 };
const build = (over = {}) => worldModelFromServer({ batchId: 'b', run, records, scenarios: [scenario(1, 1.05), scenario(2, 1.1)], fixedIndices: [], ...over });

test('rebuilds the stored run exactly, in the shape of the table', () => {
  const wm = build()!;
  assert.equal(wm.scenario_number, 2);
  assert.equal(wm.growth_strategy, 'leader_led');
  const tree = wm.world_model_tree!;
  assert.equal(tree.original_total, 1000);
  assert.equal(tree.final_total, 1100);
  assert.equal(tree.total_change_pct, '+10.00%');
  const sales = tree.macro_categories.flatMap(m => m.categories).find(c => c.label === 'Sales')!;
  assert.deepEqual(sales.data_points.map(p => [p.column, p.original_value, p.final_value]), [['FY2023', 300, 340], ['FY2024', 500, 560]]);
  assert.equal(wm.data_basis?.estimated_share, 0.25);
});

test('cells locked by label are found by their unchanged value', () => {
  const rent = build()!.world_model_tree!.macro_categories.flatMap(m => m.categories).find(c => c.label === 'Rent')!;
  assert.ok(rent.data_points.every(p => p.status === 'fixed'));
  const none = build({ scenarios: [scenario(2, 1.1, { fixed_indices_count: 0 })] })!.world_model_tree!;
  assert.equal(none.relationships.fixed_points_count, 0);
});

test('returns nothing rather than guess when the stored parts do not belong together', () => {
  assert.equal(build({ records: records.slice(1) }), null);
  assert.equal(build({ records: records.map(r => ({ ...r, Value: r.Value * 2 })) }), null);
  assert.equal(build({ scenarios: [scenario(1, 1.05)] }), null);
});

test('a tree grouped by its source columns is put back into rows and periods', () => {
  const tree = build()!.world_model_tree!;
  const points = tree.macro_categories.flatMap(m => m.categories.flatMap(c => c.data_points))
    .map(p => ({ ...p, column: 'Value' }));
  const wrong = { ...tree, macro_categories: [{ ...tree.macro_categories[0], label: 'file', categories: [{ ...tree.macro_categories[0].categories[0], label: 'file', data_points: points }] }] };
  const fixed = normaliseTree(wrong);
  assert.deepEqual(fixed.macro_categories.map(m => m.label).sort(), ['Costs', 'Income']);
  assert.equal(fixed.final_total, tree.final_total);
  assert.ok(fixed.macro_categories[0].categories[0].data_points.every(p => p.column.startsWith('FY')));
});

test('periods are read, ordered and ranged by time', () => {
  assert.deepEqual(sortPeriods(['Q2_2024', 'Q4_2023', 'Q1_2022']), ['Q1_2022', 'Q4_2023', 'Q2_2024']);
  assert.deepEqual(periodRange(['FY2024', 'FY2022', 'FY2023']), { start: 'FY2022', end: 'FY2024', type: 'yearly' });
  assert.deepEqual(periodRange(['Q2 2024', 'Q4 2023']), { start: 'Q4_2023', end: 'Q2_2024', type: 'quarterly' });
  assert.equal(periodRange(['North', 'South']), null);
  assert.deepEqual(periodsBetween('FY2022', 'FY2024'), ['FY2022', 'FY2023', 'FY2024']);
  assert.deepEqual(periodsBetween('Q3_2023', 'Q1_2024'), ['Q3_2023', 'Q4_2023', 'Q1_2024']);
  assert.equal(parsePeriod('Mar 2024')?.part, 3);
  assert.equal(periodLabel('FY2024'), '2024');
});

test('the periods that follow', () => {
  assert.deepEqual(periodsAfter('FY2024', 2), ['FY2025', 'FY2026']);
  assert.deepEqual(periodsAfter('Q3 2024', 3), ['Q4_2024', 'Q1_2025', 'Q2_2025']);
  assert.deepEqual(periodsAfter('2024-11', 3), ['2024-12', '2025-01', '2025-02']);
  assert.deepEqual(periodsAfter('Total', 3), []);
});
