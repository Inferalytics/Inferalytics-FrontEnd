import test from 'node:test';
import assert from 'node:assert/strict';
import type { DatasetDesign, DesignCellStatus } from '../src/types/api.ts';
import { effects, fillEdits, fitColumns, inputSources, sourcesOf, stretch, applyEdits, clearEdits, estimatedCells, inverseEdits, pasteEdits, rangeToTsv, rowFormatter, selectionStats } from '../src/lib/sheet.ts';
import { approvalProblem, parseCellInput, rowSource } from '../src/lib/datasetDesign.ts';

const row = (values: number[], status: DesignCellStatus) => Object.fromEntries(values.map((value, i) => [`FY${2024 + i}`, { value, status }]));
const dim = (id: string, unit: string, formula: DatasetDesign['dimensions'][0]['formula'] = null) =>
  ({ id, name: id, unit, group: 'G', kind: formula ? 'derived' as const : 'input' as const, formula, optimise: true });

// "margin" is listed before the rows it uses, to check the order of calculation
const design: DatasetDesign = {
  version: 1, status: 'draft', granularity: 'yearly',
  periods: [2024, 2025].map(y => ({ key: `FY${y}`, label: `${y}`, projected: false })),
  dimensions: [
    dim('margin', '$M', { op: 'difference', of: ['revenue', 'cost'], scale: 1 }),
    dim('revenue', '$M', { op: 'product', of: ['units', 'price'], scale: 0.001 }),
    dim('units', 'k'), dim('price', '$'), dim('cost', '$M'),
    dim('growth', '%', { op: 'yoy', of: ['units'], scale: 1 }),
  ],
  cells: {
    units: row([1000, 1100], 'file'), price: { ...row([50, 50], 'file'), FY2025: { value: 50, status: 'estimated' } }, cost: row([20, 22], 'user'),
    revenue: row([50, 55], 'derived'), margin: row([30, 33], 'derived'), growth: { FY2025: { value: 10, status: 'derived' } },
  },
  last_changed: [], updated_at: null,
};
const rows = design.dimensions;

test('an edit recalculates every row that depends on it, and leaves the original alone', () => {
  const next = applyEdits(design, [{ dimension: 'units', period: 'FY2025', value: 1200 }]);
  assert.equal(next.cells.revenue.FY2025.value, 60);
  assert.equal(next.cells.margin.FY2025.value, 38);
  assert.equal(next.cells.growth.FY2025.value, 20);
  assert.equal(next.cells.units.FY2025.status, 'user');
  assert.equal(design.cells.margin.FY2025.value, 33);
});

test('clearing an input empties what is calculated from it', () => {
  const next = applyEdits(design, [{ dimension: 'units', period: 'FY2024', value: null }]);
  assert.equal(next.cells.revenue.FY2024, undefined);
  assert.equal(next.cells.growth.FY2025, undefined);
});

test('a figure calculated from an estimate counts as an estimate', () => {
  assert.deepEqual([...estimatedCells(design)].sort(), ['margin|FY2025', 'price|FY2025', 'revenue|FY2025']);
});

test('pasting a block from Excel skips calculated rows, text and anything past the edge', () => {
  const { edits, skipped } = pasteEdits('1\t2\r\n1,050\t(5)\tx\r\nn/a\t60\r\n', design, rows, { r0: 1, r1: 1, c0: 0, c1: 0 });
  assert.deepEqual(edits, [
    { dimension: 'units', period: 'FY2024', value: 1050 },
    { dimension: 'units', period: 'FY2025', value: -5 },
    { dimension: 'price', period: 'FY2025', value: 60 },
  ]);
  assert.equal(skipped, 4);
});

test('one copied value fills the selection', () => {
  const { edits } = pasteEdits('7', design, rows, { r0: 2, r1: 3, c0: 0, c1: 1 });
  assert.equal(edits.length, 4);
  assert.ok(edits.every(e => e.value === 7));
});

test('copy, clear and undo', () => {
  const g = { r0: 1, r1: 2, c0: 0, c1: 1 };
  assert.equal(rangeToTsv(design, rows, g), '50\t55\n1000\t1100');
  const cleared = clearEdits(design, rows, g);
  assert.deepEqual(cleared.map(e => e.dimension), ['units', 'units']);
  const back = applyEdits(applyEdits(design, cleared), inverseEdits(design, cleared));
  assert.equal(back.cells.margin.FY2025.value, 33);
});

test('sum and average only when the selected rows share a unit', () => {
  assert.deepEqual(selectionStats(design, rows, { r0: 0, r1: 1, c0: 0, c1: 1 }), { count: 4, sum: 168, average: 42 });
  assert.deepEqual(selectionStats(design, rows, { r0: 2, r1: 3, c0: 0, c1: 0 }), { count: 2, sum: null, average: null });
});

test('a row is written with the same decimals throughout', () => {
  assert.equal(rowFormatter([1.8, 1.91], '%')(1.8), '1.8%');
  assert.equal(rowFormatter([128.4, 134], '$')(134), '134.0');
  assert.equal(rowFormatter([950.5, 1050], 'GWh')(950.5), '951');
  assert.equal(parseCellInput('(1,200)'), -1200);
});

test('negatives are written in parentheses', () => {
  const f = rowFormatter([-1200, 30], '$M');
  assert.equal(f(-1200), '(1,200)');
  assert.equal(f(-0.2), '0');
  assert.equal(rowFormatter([-2.14], '%')(-2.14), '(2.1%)');
});

test('a calculated cell names the cells it comes from', () => {
  assert.deepEqual([...sourcesOf(design, rows[0], 1)], ['revenue|FY2025', 'cost|FY2025']);
  assert.deepEqual([...sourcesOf(design, rows[5], 1)], ['units|FY2025', 'units|FY2024']);
  assert.equal(sourcesOf(design, rows[5], 0).size, 0);
  assert.equal(sourcesOf(design, rows[2], 0).size, 0);
});

test('the effect of an edit on every figure it moves', () => {
  const after = applyEdits(design, [{ dimension: 'units', period: 'FY2025', value: 1210 }]);
  assert.deepEqual([...effects(design, after)], [['margin|FY2025', '+17%'], ['revenue|FY2025', '+10%'], ['growth|FY2025', '+11 pts']]);
});

test('dragging one figure copies it, dragging several carries on their line', () => {
  const five: DatasetDesign = { ...design, periods: [2024, 2025, 2026, 2027].map(y => ({ key: `FY${y}`, label: `${y}`, projected: false })) };
  const one = { r0: 4, r1: 4, c0: 1, c1: 1 };
  assert.deepEqual(fillEdits(five, rows, one, stretch(one, { r: 4, c: 3 })!).map(e => e.value), [22, 22]);
  const two = { r0: 4, r1: 4, c0: 0, c1: 1 };
  assert.deepEqual(fillEdits(five, rows, two, stretch(two, { r: 4, c: 3 })!).map(e => e.value), [24, 26]);
  assert.deepEqual(stretch(one, { r: 4, c: 1 }), null);
  const calc = { r0: 0, r1: 0, c0: 0, c1: 0 };
  assert.deepEqual(fillEdits(five, rows, calc, stretch(calc, { r: 0, c: 2 })!), []);
});

test('counts where the inputs come from, leaving calculated rows out', () => {
  assert.deepEqual(inputSources(design), { total: 6, user: 2, web: 0, file: 3 });
});

test('columns fill the sheet when there are few, and keep their size when there are many', () => {
  const cols = [{ min: 200, max: 300 }, { min: 80, max: 150, flex: true }, { min: 80, max: 150, flex: true }];
  assert.deepEqual(fitColumns(1000, cols), [300, 350, 350]);
  assert.deepEqual(fitColumns(480, cols), [250, 115, 115]);
  assert.deepEqual(fitColumns(300, cols), [200, 80, 80]);
});

test('says where a row comes from and what stops approval', () => {
  assert.equal(rowSource(design, rows[0]), '= revenue − cost');
  assert.equal(rowSource(design, rows[2]), 'Your file');
  assert.equal(rowSource(design, rows[3]), 'Your file 1 · Estimate 1');
  const only = (ids: string[], d = design) => approvalProblem({ ...d, dimensions: d.dimensions.map(x => ({ ...x, optimise: ids.includes(x.id) })) });
  assert.equal(only(['revenue', 'cost']), null);
  assert.match(only([])!, /at least one/);
  assert.match(only(['revenue', 'units'])!, /\$M, k/);
  assert.match(only(['growth'])!, /growth needs a figure for 2024/);
});
