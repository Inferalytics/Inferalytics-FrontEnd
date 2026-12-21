import type { DatasetDesign, DesignCell, DesignCellEdit, DesignDimension, SummaryMeasure } from '../types/api.ts';
import { parseCellInput } from './datasetDesign.ts';
import { calculate, type Scale } from './sheetView.ts';

/** The spreadsheet behaviour of the design table: live formulas, copy and paste, selection totals. */

/** The server accepts this many cells in one save. */
export const MAX_EDITS_PER_SAVE = 200;

export interface CellPos { r: number; c: number }
export interface CellRange { r0: number; r1: number; c0: number; c1: number }

export const rangeOf = (a: CellPos, b: CellPos): CellRange => ({
  r0: Math.min(a.r, b.r), r1: Math.max(a.r, b.r), c0: Math.min(a.c, b.c), c1: Math.max(a.c, b.c),
});
export const inRange = (g: CellRange, r: number, c: number) => r >= g.r0 && r <= g.r1 && c >= g.c0 && c <= g.c1;
export const rangeSize = (g: CellRange) => (g.r1 - g.r0 + 1) * (g.c1 - g.c0 + 1);

/** Calculated rows ordered so that every row comes after the rows it uses. */
function derivedInOrder(design: DatasetDesign): DesignDimension[] {
  const byId = new Map(design.dimensions.map(d => [d.id, d]));
  const seen = new Set<string>();
  const out: DesignDimension[] = [];
  const visit = (d: DesignDimension) => {
    if (seen.has(d.id)) return;
    seen.add(d.id);
    for (const id of d.formula?.of ?? []) { const input = byId.get(id); if (input) visit(input); }
    if (d.formula) out.push(d);
  };
  design.dimensions.forEach(visit);
  return out;
}

/** The cells a calculated cell reads, or null when one is missing. */
function inputsOf(design: DatasetDesign, cells: DatasetDesign['cells'], dim: DesignDimension, i: number): DesignCell[] | null {
  const f = dim.formula!;
  const key = design.periods[i].key;
  let found: (DesignCell | undefined)[];
  if (f.op === 'yoy') {
    const lag = design.granularity === 'yearly' ? 1 : 4;
    if (i < lag) return null;
    found = [cells[f.of[0]]?.[key], cells[f.of[0]]?.[design.periods[i - lag].key]];
  } else found = f.of.map(id => cells[id]?.[key]);
  return found.every((c): c is DesignCell => !!c) ? found : null;
}

/**
 * The table with unsaved edits applied and its formulas recalculated, so typing a value shows its
 * effect at once. Mirrors the server's arithmetic; the server's answer replaces this when it arrives.
 */
export function applyEdits(design: DatasetDesign, edits: DesignCellEdit[]): DatasetDesign {
  if (edits.length === 0) return design;
  const cells = { ...design.cells };
  for (const e of edits) {
    const row = { ...cells[e.dimension] };
    if (e.value === null) delete row[e.period];
    else row[e.period] = { value: e.value, status: 'user' };
    cells[e.dimension] = row;
  }
  for (const dim of derivedInOrder(design)) {
    const row: Record<string, DesignCell> = {};
    design.periods.forEach((p, i) => {
      const inputs = inputsOf(design, cells, dim, i);
      const value = inputs && calculate(dim.formula!.op, inputs.map(c => c.value));
      if (value !== null) row[p.key] = { value: Number((value * dim.formula!.scale).toFixed(6)), status: 'derived' };
    });
    cells[dim.id] = row;
  }
  return withSummaries({ ...design, cells });
}

/** One summary figure, as the server calculates it; null when there is no such figure. */
export function summaryValue(measure: SummaryMeasure, values: number[], years: number): number | null {
  const first = values[0], last = values[values.length - 1];
  if (measure === 'total') return values.reduce((a, b) => a + b, 0);
  if (measure === 'average') return values.reduce((a, b) => a + b, 0) / values.length;
  if (first === 0) return null;
  if (measure === 'change') return (last / first - 1) * 100;
  if (first < 0 || last < 0 || years <= 0) return null;
  return ((last / first) ** (1 / years) - 1) * 100;
}

/** The summary columns worked out again from the cells, so they follow an edit before the server answers. */
export function withSummaries(design: DatasetDesign): DatasetDesign {
  if (!design.summaries?.length) return design;
  const keys = design.periods.map(p => p.key);
  const summaries = design.summaries.map(s => {
    const a = keys.indexOf(s.start), b = keys.indexOf(s.end);
    const values: Record<string, number> = {};
    if (a >= 0 && b >= a) {
      const span = keys.slice(a, b + 1);
      const years = (span.length - 1) / (design.granularity === 'yearly' ? 1 : 4);
      for (const id of s.dimensions) {
        const row = design.cells[id] ?? {};
        if (span.some(k => !row[k])) continue;
        const v = summaryValue(s.measure, span.map(k => row[k].value), years);
        if (v !== null) values[id] = Number(v.toFixed(6));
      }
    }
    return { ...s, values };
  });
  return { ...design, summaries };
}

/** Keys (`row|period`) of every figure that is an estimate or is calculated from one. */
export function estimatedCells(design: DatasetDesign): Set<string> {
  const out = new Set<string>();
  for (const [id, row] of Object.entries(design.cells)) {
    for (const [p, c] of Object.entries(row)) if (c.status === 'estimated' || c.status === 'interpolated') out.add(`${id}|${p}`);
  }
  const lag = design.granularity === 'yearly' ? 1 : 4;
  for (const dim of derivedInOrder(design)) {
    const f = dim.formula!;
    design.periods.forEach((p, i) => {
      const keys = f.op === 'yoy' ? [p.key, design.periods[i - lag]?.key] : [p.key];
      if (f.of.some(id => keys.some(k => k && out.has(`${id}|${k}`)))) out.add(`${dim.id}|${p.key}`);
    });
  }
  return out;
}

const SCALED_UNIT = /(^|[^a-z])(k|m|mm|mn|bn|b|t)([^a-z]|$)|thousand|million|billion/i;

/**
 * Writes a whole row with the same number of decimals, so the figures line up. `scale` shortens
 * large figures to K or M, except in rows whose unit already does ("$M") or that are too small.
 */
export function rowFormatter(values: number[], unit: string, scale: Scale = 'full'): (v: number) => string {
  const by = scale === 'K' ? 1e3 : 1e6;
  if (scale !== 'full' && !unit.includes('%') && !SCALED_UNIT.test(unit) && values.some(v => Math.abs(v) >= by)) {
    const decimals = (v: number) => String(Math.round((Math.abs(v) / by) * 100) / 100).split('.')[1]?.length ?? 0;
    const d = Math.max(0, ...values.map(decimals));
    return v => {
      const text = (Math.abs(v) / by).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) + scale;
      return v < 0 && /[1-9]/.test(text) ? `(${text})` : text;
    };
  }
  const big = values.some(v => Math.abs(v) >= 1000);
  const needs = (v: number) => { const s = String(Math.round(Math.abs(v) * 100) / 100).split('.')[1]; return s?.length ?? 0; };
  const pct = unit.trim() === '%';
  const digits = pct ? 1 : big ? 0 : Math.min(2, Math.max(0, ...values.map(needs)));
  return v => {
    const text = Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits }) + (pct ? '%' : '');
    // negatives in parentheses, as in financial statements; a figure that rounds to zero has no sign
    return v < 0 && /[1-9]/.test(text) ? `(${text})` : text;
  };
}

/** The selected cells as text Excel and Google Sheets paste into separate cells. */
export function rangeToTsv(design: DatasetDesign, rows: DesignDimension[], g: CellRange): string {
  return rows.slice(g.r0, g.r1 + 1)
    .map(d => design.periods.slice(g.c0, g.c1 + 1).map(p => design.cells[d.id]?.[p.key]?.value ?? '').join('\t'))
    .join('\n');
}

/**
 * Cells copied from a spreadsheet as edits, starting at the top left of the selection. One copied
 * value fills the whole selection. Calculated rows and text are left alone and counted in `skipped`.
 */
export function pasteEdits(text: string, design: DatasetDesign, rows: DesignDimension[], g: CellRange): { edits: DesignCellEdit[]; skipped: number } {
  const grid = text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n').map(l => l.split('\t'));
  const fill = grid.length === 1 && grid[0].length === 1;
  const height = fill ? g.r1 - g.r0 + 1 : grid.length;
  const edits: DesignCellEdit[] = [];
  let skipped = 0;
  for (let i = 0; i < height; i++) {
    const width = fill ? g.c1 - g.c0 + 1 : grid[i].length;
    for (let j = 0; j < width; j++) {
      const dim = rows[g.r0 + i], period = design.periods[g.c0 + j];
      const value = parseCellInput(fill ? grid[0][0] : grid[i][j]);
      if (!dim || !period || dim.kind === 'derived' || value === undefined) { skipped++; continue; }
      edits.push({ dimension: dim.id, period: period.key, value });
    }
  }
  return { edits: changedOnly(design, edits), skipped };
}

/** Edits that empty every cell the user can type in. */
export function clearEdits(design: DatasetDesign, rows: DesignDimension[], g: CellRange): DesignCellEdit[] {
  const edits: DesignCellEdit[] = [];
  for (const d of rows.slice(g.r0, g.r1 + 1)) {
    if (d.kind === 'derived') continue;
    for (const p of design.periods.slice(g.c0, g.c1 + 1)) edits.push({ dimension: d.id, period: p.key, value: null });
  }
  return changedOnly(design, edits);
}

/** Leaves out edits that would not change the figure. */
export function changedOnly(design: DatasetDesign, edits: DesignCellEdit[]): DesignCellEdit[] {
  return edits.filter(e => (design.cells[e.dimension]?.[e.period]?.value ?? null) !== e.value);
}

/** The edits that put the figures back to what they are now. */
export function inverseEdits(design: DatasetDesign, edits: DesignCellEdit[]): DesignCellEdit[] {
  return edits.map(e => ({ ...e, value: design.cells[e.dimension]?.[e.period]?.value ?? null }));
}

/** Count of the selected figures, with sum and average when they share a unit. */
export function selectionStats(design: DatasetDesign, rows: DesignDimension[], g: CellRange): { count: number; sum: number | null; average: number | null } {
  const values: number[] = [];
  const units = new Set<string>();
  for (const d of rows.slice(g.r0, g.r1 + 1)) {
    for (const p of design.periods.slice(g.c0, g.c1 + 1)) {
      const c = design.cells[d.id]?.[p.key];
      if (c) { values.push(c.value); units.add(d.unit); }
    }
  }
  if (values.length === 0 || units.size > 1) return { count: values.length, sum: null, average: null };
  const sum = values.reduce((a, b) => a + b, 0);
  return { count: values.length, sum, average: sum / values.length };
}

/** About how wide a figure is, in pixels: commas, points and parentheses are narrower than digits. */
export const figureWidth = (text: string) => [...text].reduce((w, ch) => w + (/[,.()]/.test(ch) ? 4 : /[%M]/.test(ch) ? 11.5 : 7.6), 0);
/** Width that shows the widest figure in full. */
export const columnWidth = (widest: number) => Math.max(76, Math.ceil(widest) + 22);

/**
 * Widths that fill `room`: every column grows towards its `max` together, then the `flex` ones share
 * what is left. When there is too little room all keep their `min` and the sheet scrolls.
 */
export function fitColumns(room: number, cols: { min: number; max: number; flex?: boolean }[]): number[] {
  const extra = room - cols.reduce((n, c) => n + c.min, 0);
  if (extra <= 0) return cols.map(c => c.min);
  const growth = cols.reduce((n, c) => n + c.max - c.min, 0);
  const share = growth > 0 ? Math.min(1, extra / growth) : 0;
  const rest = Math.max(0, extra - growth) / Math.max(1, cols.filter(c => c.flex).length);
  return cols.map(c => Math.floor(c.min + (c.max - c.min) * share + (c.flex ? rest : 0)));
}

// ── Understanding the figures ──

/** The cells (`row|period`) a calculated cell is worked out from. */
export function sourcesOf(design: DatasetDesign, dim: DesignDimension, i: number): Set<string> {
  const f = dim.formula;
  const out = new Set<string>();
  if (!f || !design.periods[i]) return out;
  const periods = [design.periods[i]];
  if (f.op === 'yoy') {
    const before = design.periods[i - (design.granularity === 'yearly' ? 1 : 4)];
    if (!before) return out;
    periods.push(before);
  }
  for (const id of f.of) for (const p of periods) out.add(`${id}|${p.key}`);
  return out;
}

/** How much each calculated figure moved, e.g. "+4.2%" (rates move in points: "+1.2 pts"). */
export function effects(before: DatasetDesign, after: DatasetDesign): Map<string, string> {
  const out = new Map<string, string>();
  for (const d of after.dimensions) {
    if (!d.formula) continue;
    for (const p of after.periods) {
      const was = before.cells[d.id]?.[p.key]?.value, now = after.cells[d.id]?.[p.key]?.value;
      if (was === undefined || now === undefined || was === now) continue;
      const rate = d.unit.trim() === '%';
      if (!rate && was === 0) continue;
      const by = rate ? now - was : ((now - was) / Math.abs(was)) * 100;
      const text = Math.abs(by).toLocaleString('en-US', { maximumFractionDigits: Math.abs(by) < 10 ? 1 : 0 });
      if (text !== '0') out.set(`${d.id}|${p.key}`, `${by > 0 ? '+' : '\u2212'}${text}${rate ? ' pts' : '%'}`);
    }
  }
  return out;
}

/** Where the typed-in figures come from. */
export function inputSources(design: DatasetDesign): { total: number; user: number; web: number; file: number } {
  const n = { total: 0, user: 0, web: 0, file: 0 };
  for (const d of design.dimensions) {
    if (d.kind === 'derived') continue;
    for (const c of Object.values(design.cells[d.id] ?? {})) {
      n.total++;
      if (c.status === 'user' || c.status === 'web' || c.status === 'file') n[c.status]++;
    }
  }
  return n;
}

/** The selection stretched to `to` in one direction, the one it was pulled furthest; null when not pulled outside. */
export function stretch(from: CellRange, to: CellPos): CellRange | null {
  const down = Math.max(to.r - from.r1, from.r0 - to.r, 0), across = Math.max(to.c - from.c1, from.c0 - to.c, 0);
  if (!down && !across) return null;
  return across >= down
    ? { ...from, c0: Math.min(from.c0, to.c), c1: Math.max(from.c1, to.c) }
    : { ...from, r0: Math.min(from.r0, to.r), r1: Math.max(from.r1, to.r) };
}

/**
 * Dragging the corner of a selection, as in Excel: one figure is copied, two or more carry on
 * their straight line. Calculated rows are left alone.
 */
export function fillEdits(design: DatasetDesign, rows: DesignDimension[], from: CellRange, to: CellRange): DesignCellEdit[] {
  const across = from.r0 === to.r0 && from.r1 === to.r1;
  const valueAt = (r: number, c: number) => design.cells[rows[r].id]?.[design.periods[c].key]?.value;
  const edits: DesignCellEdit[] = [];
  const [line0, line1] = across ? [from.r0, from.r1] : [from.c0, from.c1];
  const [a0, a1] = across ? [from.c0, from.c1] : [from.r0, from.r1];
  const [b0, b1] = across ? [to.c0, to.c1] : [to.r0, to.r1];
  for (let line = line0; line <= line1; line++) {
    const points: [number, number][] = [];
    for (let i = a0; i <= a1; i++) { const v = across ? valueAt(line, i) : valueAt(i, line); if (v !== undefined) points.push([i, v]); }
    if (points.length === 0) continue;
    const mx = points.reduce((s, p) => s + p[0], 0) / points.length, my = points.reduce((s, p) => s + p[1], 0) / points.length;
    const spread = points.reduce((s, p) => s + (p[0] - mx) ** 2, 0);
    const slope = spread === 0 ? 0 : points.reduce((s, p) => s + (p[0] - mx) * (p[1] - my), 0) / spread;
    for (let i = b0; i <= b1; i++) {
      if (i >= a0 && i <= a1) continue;
      const [r, c] = across ? [line, i] : [i, line];
      if (rows[r].kind === 'derived') continue;
      edits.push({ dimension: rows[r].id, period: design.periods[c].key, value: Number((my + slope * (i - mx)).toFixed(6)) });
    }
  }
  return changedOnly(design, edits);
}
