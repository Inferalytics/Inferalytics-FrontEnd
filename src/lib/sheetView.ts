import type { DatasetDesign, DesignDimension } from '../types/api.ts';

/** What the sheet shows next to the figures, and how large figures are written. */
export type Scale = 'full' | 'K' | 'M';
export interface SheetView { trend: boolean; scale: Scale }
export const DEFAULT_VIEW: SheetView = { trend: true, scale: 'full' };

const KEY = 'sheet-view';
export function loadView(): SheetView {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<SheetView>;
    return { trend: v.trend !== false, scale: v.scale === 'K' || v.scale === 'M' ? v.scale : 'full' };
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
