import { arithmetic } from './arithmetic.ts';
import type {
  DatasetDesign,
  DesignCellStatus,
  DesignDimension,
} from '../types/api.ts';

/** User-facing name for where a value came from. */
export const STATUS_LABEL: Record<DesignCellStatus, string> = {
  estimated: 'Estimate',
  interpolated: 'Interpolated',
  user: 'Your value',
  web: 'Web data',
  file: 'Your file',
  derived: 'Calculated',
};

/** Cell tint per status, shown with Details on (legend swatches use the same classes). */
export const STATUS_CELL_CLASS: Record<DesignCellStatus, string> = {
  estimated: 'bg-[#FFF6E3]',
  interpolated: 'bg-[#EAF2FE]',
  user: 'bg-[#E3F0F8]',
  web: 'bg-[#F8EAF2]',
  file: 'bg-[#E2F4EE]',
  derived: 'bg-white',
};

/** Rows grouped in display order (groups appear in the order of their first row). */
export function groupDimensions(design: DatasetDesign): { group: string; dimensions: DesignDimension[] }[] {
  const groups: { group: string; dimensions: DesignDimension[] }[] = [];
  for (const dim of design.dimensions) {
    const existing = groups.find(g => g.group === dim.group);
    if (existing) existing.dimensions.push(dim);
    else groups.push({ group: dim.group, dimensions: [dim] });
  }
  return groups;
}

/** How many cells have each status. */
export function countByStatus(design: DatasetDesign): Record<DesignCellStatus, number> {
  const counts: Record<DesignCellStatus, number> = {
    estimated: 0, interpolated: 0, user: 0, web: 0, file: 0, derived: 0,
  };
  for (const row of Object.values(design.cells)) {
    for (const cell of Object.values(row)) counts[cell.status] += 1;
  }
  return counts;
}

export function formatDesignValue(value: number): string {
  const digits = Math.abs(value) >= 1000 ? 0 : 2;
  return value.toLocaleString('en-US', { maximumFractionDigits: digits });
}

const FORMULA_JOINER: Record<string, string> = {
  product: ' × ',
  sum: ' + ',
  difference: ' − ',
  ratio: ' ÷ ',
};

/** Short description of a calculated row, e.g. "Store count × Sales per store" or "Y/Y of Revenue". */
export function formulaLabel(design: DatasetDesign, dim: DesignDimension): string | null {
  if (!dim.formula) return null;
  const names = dim.formula.of.map(id => design.dimensions.find(d => d.id === id)?.name ?? id);
  if (dim.formula.op === 'yoy') return `Y/Y of ${names[0]}`;
  const f = dim.formula;
  const text = names.join(FORMULA_JOINER[f.op] ?? ', ');
  // thousands only convert the unit ($k to $M), which the row's unit already says
  if ([1, 0.001, 0.000001, 1000, 1000000].includes(f.scale)) return text;
  const grouped = f.op === 'product' || f.op === 'ratio' ? text : `(${text})`;
  return f.scale === 0.01 ? `${grouped} ÷ 100` : `${grouped} × ${f.scale}`;
}

/** Where a row's figures come from: its formula, or who supplied them ("Your value 2 · Estimate 3"). */
export function rowSource(design: DatasetDesign, dim: DesignDimension): string {
  if (dim.formula) return `= ${formulaLabel(design, dim)}`;
  const counts = new Map<DesignCellStatus, number>();
  for (const c of Object.values(design.cells[dim.id] ?? {})) counts.set(c.status, (counts.get(c.status) ?? 0) + 1);
  if (counts.size === 0) return 'Empty';
  return [...counts].map(([s, n]) => (counts.size === 1 ? STATUS_LABEL[s] : `${STATUS_LABEL[s]} ${n}`)).join(' · ');
}

/** What still stops the table from being approved, or null. The server applies the same rules. */
export function approvalProblem(design: DatasetDesign): string | null {
  const rows = design.dimensions.filter(d => d.optimise);
  if (rows.length === 0) return 'Choose at least one row to optimise';
  const units = new Map(rows.map(d => [d.unit.trim().toLowerCase(), d.unit.trim() || 'no unit']));
  if (units.size > 1) return `Optimise rows with the same unit only. Now: ${[...units.values()].join(', ')}`;
  for (const d of rows) {
    const gap = design.periods.find(p => !design.cells[d.id]?.[p.key]);
    if (gap) return `${d.name} needs a figure for ${gap.label}`;
  }
  return null;
}

/**
 * Parse what the user typed into a cell.
 * Returns null to clear the cell, a number to save, or undefined when the text is not a number.
 */
export function parseCellInput(text: string): number | null | undefined {
  // "=30*1.1" is worked out, like in a spreadsheet
  if (/^\s*=/.test(text)) return arithmetic(text.replace('=', ''));
  // spreadsheets write negatives as (123)
  const cleaned = text.trim().replace(/[,\s$€£%]/g, '').replace(/^\((.+)\)$/, '-$1');
  if (cleaned === '') return null;
  if (!/^-?(\d+\.?\d*|\.\d+)(e-?\d+)?$/i.test(cleaned)) return undefined;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : undefined;
}

const csvField = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** The design as CSV: one row per dimension, one column per period. */
export function designToCsv(design: DatasetDesign): string {
  const header = ['Dimension', 'Unit', 'Group', ...design.periods.map(p => p.label)];
  const rows = design.dimensions.map(dim => {
    const cells = design.cells[dim.id] ?? {};
    return [dim.name, dim.unit, dim.group, ...design.periods.map(p => (cells[p.key] ? String(cells[p.key].value) : ''))];
  });
  return [header, ...rows].map(r => r.map(csvField).join(',')).join('\n');
}

/** Legend swatch border per status, so pale fills stay visible. */
export const STATUS_SWATCH_BORDER: Record<DesignCellStatus, string> = {
  estimated: '#E2B45F', interpolated: '#A9C4EC', user: '#0072B2', web: '#CC79A7', file: '#009E73', derived: '#D9D9D9',
};
