import type { DatasetDesign, DesignDimension } from '../types/api.ts';

/** What the sheet shows next to the figures, and how large figures are written. */
export type Scale = 'full' | 'K' | 'M';
export interface SheetView { trend: boolean; yoy: boolean; scale: Scale }
export const DEFAULT_VIEW: SheetView = { trend: true, yoy: true, scale: 'full' };

const KEY = 'sheet-view';
export function loadView(): SheetView {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<SheetView>;
    return { trend: v.trend !== false, yoy: v.yoy !== false, scale: v.scale === 'K' || v.scale === 'M' ? v.scale : 'full' };
  } catch { return DEFAULT_VIEW; }
}
export function saveView(v: SheetView) { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* private window */ } }

/** A row's figures as points in a box of `w` × `h`, split where the projected periods start. */
export function trendLine(design: DatasetDesign, dim: DesignDimension, w: number, h: number): { past: string; future: string; end: [number, number] } | null {
  const pts = design.periods.map((p, i) => ({ i, projected: p.projected, v: design.cells[dim.id]?.[p.key]?.value })).filter((x): x is typeof x & { v: number } => x.v !== undefined);
  if (pts.length < 2) return null;
  const lo = Math.min(...pts.map(p => p.v)), hi = Math.max(...pts.map(p => p.v)), last = design.periods.length - 1;
  const at = (p: typeof pts[0]): [number, number] => [Number(((p.i / last) * w).toFixed(1)), Number((hi === lo ? h / 2 : h - ((p.v - lo) / (hi - lo)) * h).toFixed(1))];
  const line = (x: typeof pts) => x.map(p => at(p).join(',')).join(' ');
  const split = pts.findIndex(p => p.projected);
  return {
    past: line(split < 0 ? pts : pts.slice(0, split)),
    future: split < 0 ? '' : line(pts.slice(Math.max(0, split - 1))),
    end: at(pts[pts.length - 1]),
  };
}

/** One calculated figure from its inputs (before the formula's scale). Same arithmetic as the server. */
export function calculate(op: string, v: number[]): number | null {
  switch (op) {
    case 'product': return v.reduce((a, b) => a * b, 1);
    case 'sum': return v.reduce((a, b) => a + b, 0);
    case 'difference': return v[0] - v[1];
    case 'ratio': return v[1] === 0 ? null : v[0] / v[1];
    case 'yoy': return v[1] === 0 ? null : (v[0] / v[1] - 1) * 100;
    default: return null;
  }
}

// Units of rates and ratios: a growth % of these means little (same list as the server)
const NON_ADDITIVE_UNITS = new Set(['%', 'pct', 'percent', 'percentage', 'pp', 'bps', 'ratio', 'rate', 'x', '×', 'day', 'days', 'score', 'index']);

/** Whether a row has a meaningful growth rate: money and volumes, not rates, ratios or Y/Y rows. */
export function hasGrowthRate(dim: DesignDimension): boolean {
  if (dim.formula && (dim.formula.op === 'yoy' || dim.formula.op === 'ratio')) return false;
  const unit = dim.unit.trim().toLowerCase();
  return !unit.includes('%') && !NON_ADDITIVE_UNITS.has(unit);
}

/**
 * The Y/Y growth shown under each figure of a row, by period key, e.g. "+4.0%". Compared with the
 * period a year before (the same quarter for quarterly tables); left out where that figure is
 * missing, zero or negative.
 */
export function yoyUnder(design: DatasetDesign, dim: DesignDimension): Map<string, string> {
  const out = new Map<string, string>();
  if (!hasGrowthRate(dim)) return out;
  const lag = design.granularity === 'yearly' ? 1 : 4;
  const row = design.cells[dim.id] ?? {};
  design.periods.forEach((p, i) => {
    const before = design.periods[i - lag] && row[design.periods[i - lag].key]?.value;
    const now = row[p.key]?.value;
    if (before === undefined || now === undefined || before <= 0) return;
    const pct = (now / before - 1) * 100;
    const text = Math.abs(pct).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    out.set(p.key, text === '0.0' ? '0.0%' : `${pct > 0 ? '+' : '\u2212'}${text}%`);
  });
  return out;
}
