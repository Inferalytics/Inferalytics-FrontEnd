import type { DatasetDesign, DesignCellEdit } from '../types/api.ts';

/** One value the web lookup found, next to what the table had before. */
export interface WebValue {
  dimension: string;
  name: string;
  unit: string;
  period: string;
  periodLabel: string;
  before: number | null;
  value: number;
  source: string;
  url: string | null;
  /** 0 to 1 from the server; shown as High / Medium / Low */
  confidence: number | null;
  use: boolean;
}

/** A value read from a web page is often another figure altogether (a year, a rank, a page title). */
export const looksWrong = (before: number | null, value: number) => {
  if (before === null || before === 0) return false;
  const ratio = value / before;
  return ratio < 1 / 3 || ratio > 3;
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');

/**
 * What the lookup would change: web values go into the latest finished period, and values from the
 * user or their files are kept. `before` is the table as it was when the lookup started, `now` the
 * table with the web values the server has written, and `found` the values it reported.
 */
export function webValues(before: DatasetDesign, now: DatasetDesign, found: { metric: string; value: number; source: string; confidence?: number | null }[]): WebValue[] {
  const period = [...before.periods].reverse().find(p => !p.projected);
  if (!period) return [];
  return before.dimensions.filter(d => d.kind === 'input').flatMap(d => {
    const old = before.cells[d.id]?.[period.key];
    if (old?.status === 'user' || old?.status === 'file') return [];
    const cell = now.cells[d.id]?.[period.key];
    const written = cell?.status === 'web' ? cell : null;
    const reported = [...found].reverse().find(f => norm(f.metric) === norm(d.name));
    const value = written?.value ?? reported?.value;
    if (value === undefined || value === old?.value) return [];
    return [{
      dimension: d.id, name: d.name, unit: d.unit, period: period.key, periodLabel: period.label,
      before: old?.value ?? null, value,
      source: written?.source_name || reported?.source || 'Web page',
      url: written?.source_url && /^https?:\/\//i.test(written.source_url) ? written.source_url : null,
      confidence: written?.confidence ?? reported?.confidence ?? null,
      use: !looksWrong(old?.value ?? null, value),
    }];
  });
}

/** Writing a value back marks it as the user's own, which also keeps the web value out from then on. */
export const rejected = (values: WebValue[]): DesignCellEdit[] =>
  values.filter(v => !v.use).map(v => ({ dimension: v.dimension, period: v.period, value: v.before }));
