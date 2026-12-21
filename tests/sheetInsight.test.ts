import test from 'node:test';
import assert from 'node:assert/strict';
import type { DatasetDesign, DesignFormula } from '../src/types/api.ts';
import { checkTable } from '../src/lib/sheetChecks.ts';
import { trendLine } from '../src/lib/sheetView.ts';
import { applyEdits, rowFormatter, summaryValue, withSummaries } from '../src/lib/sheet.ts';
import { formulaLabel, parseCellInput } from '../src/lib/datasetDesign.ts';

const YEARS = [2022, 2023, 2024, 2025];
const dim = (id: string, name: string, unit: string, formula: DesignFormula | null = null) =>
  ({ id, name, unit, group: 'G', kind: formula ? 'derived' as const : 'input' as const, formula, optimise: false });
const cells = (...v: number[]) => Object.fromEntries(v.map((value, i) => [`FY${YEARS[i]}`, { value, status: 'estimated' as const }]));
const make = (profit: DesignFormula): DatasetDesign => applyEdits({
  version: 1, status: 'draft', granularity: 'yearly',
  periods: YEARS.map(y => ({ key: `FY${y}`, label: `${y}`, projected: y === 2025 })),
  dimensions: [
    dim('price', 'Price', '$'), dim('units', 'Units Sold', 'units'), dim('cost', 'Cost per Unit', '$'), dim('margin', 'Margin', '%'),
    dim('rev', 'Revenue', '$', { op: 'product', of: ['price', 'units'], scale: 1 }),
    dim('gp', 'Gross Profit', '$', profit),
  ],
  cells: { price: cells(45, 48, 50, 55), units: cells(80000, 85000, 90000, 88000), cost: cells(28, 29, 30, 30), margin: cells(40, 40, 41, 42) },
  last_changed: [], updated_at: null,
}, [{ dimension: 'price', period: 'FY2022', value: 45 }]);
const wrong = make({ op: 'difference', of: ['rev', 'cost'], scale: 1 });
const gp = wrong.dimensions[5];

test('a cell works out plain arithmetic, in the usual order', () => {
  assert.equal(parseCellInput('=30*1.1'), 33);
  assert.equal(parseCellInput('= 1,200 * 1.05'), 1260);
  assert.equal(parseCellInput('=(120 - 20) / 4'), 25);
  assert.equal(parseCellInput('=2-3-4'), -5);
  assert.equal(parseCellInput('=-2*-3'), 6);
  for (const bad of ['=', '=1/0', '=2*', '=(1', '=1)', '=Revenue*2', '=1..2', '=2(3)']) assert.equal(parseCellInput(bad), undefined, bad);
});

test('a formula label shows its scale unless the unit already says it', () => {
  assert.equal(formulaLabel(wrong, { ...gp, formula: { op: 'sum', of: ['rev', 'price'], scale: 0.5 } }), '(Revenue + Price) × 0.5');
  assert.equal(formulaLabel(wrong, { ...gp, formula: { op: 'product', of: ['price', 'units'], scale: 0.001 } }), 'Price × Units Sold');
});

test('finds the total minus per-unit mistake, and names the quantity', () => {
  const [check] = checkTable(wrong);
  assert.match(check.text, /Cost per Unit is for one item, but Revenue is a total/);
  assert.match(check.text, /Multiply it by Units Sold first/);
});

test('finds percentages used as plain numbers', () => {
  const [check] = checkTable(make({ op: 'product', of: ['rev', 'margin'], scale: 1 }));
  assert.match(check.text, /100 times/);
  assert.deepEqual(checkTable(make({ op: 'product', of: ['rev', 'margin'], scale: 0.01 })), []);
});

test('finds a figure with a zero too many, and only that one', () => {
  const ok = make({ op: 'ratio', of: ['rev', 'units'], scale: 1 });
  assert.deepEqual(checkTable(ok), []);
  for (const period of ['FY2022', 'FY2024', 'FY2025']) {
    const odd = applyEdits(ok, [{ dimension: 'units', period, value: 900000 }]);
    assert.deepEqual(checkTable(odd).map(c => c.period), [period]);
  }
});

test('summary figures follow the server: cagr, change, average and total', () => {
  assert.equal(summaryValue('cagr', [100, 110, 121], 2)!.toFixed(6), '10.000000');
  assert.equal(summaryValue('change', [100, 110, 121], 2)!.toFixed(6), '21.000000');
  assert.equal(summaryValue('average', [1, 2, 6], 2), 3);
  assert.equal(summaryValue('total', [1, 2, 6], 2), 9);
  assert.equal(summaryValue('cagr', [0, 5], 1), null);
  assert.equal(summaryValue('change', [0, 5], 1), null);
  assert.equal(summaryValue('cagr', [-1, 5], 1), null);
  assert.equal(summaryValue('change', [-10, -5], 1), -50);
});

test('summary columns update with an edit, and stay empty with a gap or for other rows', () => {
  const withCagr: DatasetDesign = {
    ...wrong,
    summaries: [{ id: 's', label: 'CAGR', measure: 'cagr', start: 'FY2022', end: 'FY2024', dimensions: ['price', 'units'], values: {} }],
  };
  const before = withSummaries(withCagr).summaries![0].values;
  assert.ok('price' in before && !('rev' in before));
  const after = applyEdits(withCagr, [{ dimension: 'price', period: 'FY2024', value: 4 * before.price }]).summaries![0].values;
  assert.notEqual(after.price, before.price);
  const gap = applyEdits(withCagr, [{ dimension: 'price', period: 'FY2023', value: null }]).summaries![0].values;
  assert.ok(!('price' in gap));
  const quarterly = withSummaries({ ...withCagr, granularity: 'quarterly' }).summaries![0].values;
  assert.ok(quarterly.price > before.price);
});

test('designs without summary columns are left as they are', () => {
  assert.equal(withSummaries(wrong), wrong);
});

test('the trend line is dashed from the last finished period on', () => {
  const t = trendLine(wrong, wrong.dimensions[0], 60, 10)!;
  assert.equal(t.past, '0,10 20,7 40,5');
  assert.equal(t.future, '40,5 60,0');
});

test('large figures in K or M, unless the unit says so already', () => {
  assert.equal(rowFormatter([4500000, 3600000], '$', 'M')(4500000), '4.5M');
  assert.equal(rowFormatter([-4500000], '$', 'K')(-4500000), '(4,500K)');
  assert.equal(rowFormatter([4500], '$M', 'K')(4500), '4,500');
  assert.equal(rowFormatter([45], '$', 'K')(45), '45');
});
