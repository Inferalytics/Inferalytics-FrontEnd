import test from 'node:test';
import assert from 'node:assert/strict';
import type { DatasetDesign, DesignDimension, DesignFormula } from '../src/types/api.ts';
import { DEFAULT_VIEW, hasGrowthRate, yoyUnder } from '../src/lib/sheetView.ts';
import { applyEdits } from '../src/lib/sheet.ts';

const dim = (id: string, unit: string, formula: DesignFormula | null = null): DesignDimension =>
  ({ id, name: id, unit, group: 'G', kind: formula ? 'derived' : 'input', formula, optimise: false });

const yearly = (values: Record<string, (number | undefined)[]>, dims: DesignDimension[]): DatasetDesign => ({
  version: 1, status: 'draft', granularity: 'yearly',
  periods: [2024, 2025, 2026, 2027].map(y => ({ key: `FY${y}`, label: `${y}`, projected: false })),
  dimensions: dims,
  cells: Object.fromEntries(Object.entries(values).map(([id, v]) => [id, Object.fromEntries(
    v.flatMap((value, i) => (value === undefined ? [] : [[`FY${2024 + i}`, { value, status: 'estimated' as const }]])),
  )])),
  last_changed: [], updated_at: null,
});

test('Y/Y under figures is on by default', () => {
  assert.equal(DEFAULT_VIEW.yoy, true);
});

test('each figure shows its growth on the year before', () => {
  const gen = dim('gen', 'GWh');
  const out = yoyUnder(yearly({ gen: [50, 52, 52, 49.4] }, [gen]), gen);
  assert.deepEqual([...out.entries()], [['FY2025', '+4.0%'], ['FY2026', '0.0%'], ['FY2027', '−5.0%']]);
});

test('a missing, zero or negative figure before gives no growth', () => {
  const p = dim('p', '$M');
  const out = yoyUnder(yearly({ p: [undefined, 10, 0, 5] }, [p]), p);
  assert.deepEqual([...out.keys()], ['FY2026']);   // 10 → 0 is −100%; 0 → 5 has no base
  const neg = yoyUnder(yearly({ p: [-5, 2, 4, 6] }, [p]), p);
  assert.equal(neg.has('FY2025'), false);
});

test('rates, ratios and Y/Y rows get no growth line', () => {
  assert.equal(hasGrowthRate(dim('m', '%')), false);
  assert.equal(hasGrowthRate(dim('r', 'ratio')), false);
  assert.equal(hasGrowthRate(dim('y', 'pct', { op: 'yoy', of: ['gen'], scale: 1 })), false);
  assert.equal(hasGrowthRate(dim('q', 'x', { op: 'ratio', of: ['a', 'b'], scale: 1 })), false);
  assert.equal(hasGrowthRate(dim('rev', '$M', { op: 'product', of: ['a', 'b'], scale: 1 })), true);
});

test('quarterly tables compare with the same quarter a year before', () => {
  const s = dim('s', '$M');
  const quarters = ['Q1_2024', 'Q2_2024', 'Q3_2024', 'Q4_2024', 'Q1_2025'];
  const design: DatasetDesign = {
    ...yearly({}, [s]), granularity: 'quarterly',
    periods: quarters.map(k => ({ key: k, label: k.replace('_', ' '), projected: false })),
    cells: { s: Object.fromEntries(quarters.map((k, i) => [k, { value: [100, 90, 95, 120, 110][i], status: 'estimated' as const }])) },
  };
  assert.deepEqual([...yoyUnder(design, s).entries()], [['Q1_2025', '+10.0%']]);
});

test('an edit changes the growth at once, before the server answers', () => {
  const gen = dim('gen', 'GWh');
  const design = applyEdits(yearly({ gen: [50, 52, 54, 56] }, [gen]), [{ dimension: 'gen', period: 'FY2024', value: 60 }]);
  assert.equal(yoyUnder(design, gen).get('FY2025'), '−13.3%');
});
