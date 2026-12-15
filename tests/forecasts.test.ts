import test from 'node:test';
import assert from 'node:assert/strict';
import { comparedWith, historyOf, isOutdated, newestForecasts, periodsAhead } from '../src/lib/forecasts.ts';
import { growthOf, tableModel } from '../src/lib/tableModel.ts';

const f = (n: number, over = {}) => ({ scenario_number: n, scenario_label: 'Base Case', target_period: 'Q1_2025', forecasted_value: 60, predicted_growth_rate: 0.1, predicted_growth_rate_percentage: '10%', comparison_period: 'Q1_2024', comparison_value: 50, periods_ahead: 1, created_at: '', ...over });
const reply = (cells: number[], start: string, end: string) => ({ has_results: true, historical_values: cells, metadata: { data_range: { start_time: start, end_time: end } } }) as never;

test('history sums the rows of every period, yearly and quarterly', () => {
  assert.deepEqual(historyOf(reply([1, 2, 3, 10, 20, 30], 'FY2022', 'FY2024')), [{ period: 'FY2022', value: 11 }, { period: 'FY2023', value: 22 }, { period: 'FY2024', value: 33 }]);
  assert.deepEqual(historyOf(reply([1, 2], 'Q4_2023', 'Q1_2024')).map(h => h.period), ['Q4_2023', 'Q1_2024']);
  assert.deepEqual(historyOf(reply([1, 2, 3], 'Q4_2023', 'Q1_2024')), []);   // cells do not fit the range
});

test('a forecast made from other numbers is out of date', () => {
  const yearly = historyOf(reply([3615, 4210, 5215], 'FY2022', 'FY2024'));
  assert.equal(isOutdated(f(1, { comparison_value: 805, comparison_period: 'Q4_2023' }), yearly), true);
  // the server labels yearly periods as quarters; the value decides
  assert.equal(comparedWith(f(2, { comparison_value: 5215, comparison_period: 'Q1_2024' }), yearly), 'FY2024');
  assert.equal(isOutdated(f(1), []), false);
});

test('the newest run of every period and case is kept, oldest period first', () => {
  const kept = newestForecasts([f(1), f(5, { forecasted_value: 61 }), f(2, { scenario_label: 'Aggressive', forecasted_value: 70 }), f(3, { target_period: 'Q4_2024' })]);
  assert.deepEqual(kept.map(k => k.scenario_number), [3, 2, 5]);
});

test('a forecast from a whole scenario is the base case only between the other two', () => {
  const own = f(1, { scenario_label: 'Scenario 2 — Catch-Up 14.5%', forecasted_value: 60 });
  const low = f(2, { scenario_label: 'Conservative', forecasted_value: 55 }), high = f(3, { scenario_label: 'Aggressive', forecasted_value: 65 });
  assert.deepEqual(newestForecasts([own]).map(k => k.scenario_label), ['Scenario 2 — Catch-Up 14.5%']);
  assert.ok(newestForecasts([own, low, high]).some(k => k.scenario_label === 'Base Case' && k.forecasted_value === 60));
});

test('the chart keeps the periods between the history and the forecast', () => {
  assert.deepEqual(periodsAhead([{ period: 'Q3_2024', value: 1 }], ['Q1_2025']), ['Q4_2024', 'Q1_2025']);
  assert.deepEqual(periodsAhead([{ period: 'FY2024', value: 1 }], ['2026']).length, 2);
});

test('uploaded records become rows by period', () => {
  const m = tableModel(null, [
    { Dimension: 'A', Period: 'FY2023', Value: 10, _source: 'x' }, { Dimension: 'A', Period: 'FY2022', Value: 8 }, { Dimension: 'B', Period: 'FY2023', Value: 5 },
  ])!;
  assert.deepEqual(m.periods.map(p => p.label), ['2022', '2023']);
  assert.deepEqual(m.rows.map(r => [r.name, r.values]), [['A', [8, 10]], ['B', [null, 5]]]);
  assert.equal(growthOf(m.rows[0].values)!.total.toFixed(1), '25.0');
  assert.equal(growthOf(m.rows[1].values), null);
});
