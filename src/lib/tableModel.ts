import { columnsOf } from './columns.ts';
import type { DatasetDesign, DesignCellStatus } from '../types/api.ts';
import { groupDimensions, formulaLabel } from './datasetDesign.ts';
import { periodLabel, sortPeriods } from './periods.ts';

export interface TableRow {
  id: string;
  name: string;
  group: string;
  unit: string;
  /** Aligned with the table's periods; null = empty */
  values: (number | null)[];
  statuses: (DesignCellStatus | null)[];
  derived: boolean;
  /** false = kept as context, the optimiser leaves it alone */
  optimised: boolean;
  /** Rows it is calculated from, and how */
  inputs: string[];
  formula: string | null;
}
export interface TableModel { periods: { key: string; label: string }[]; rows: TableRow[]; source: 'design' | 'records' }

/** The workspace's table in one shape, from its design or (without one) its uploaded records. */
export function tableModel(design: DatasetDesign | null, records: Record<string, unknown>[]): TableModel | null {
  if (design && design.dimensions.length > 0) {
    return {
      source: 'design',
      periods: design.periods.map(p => ({ key: p.key, label: p.label })),
      rows: groupDimensions(design).flatMap(g => g.dimensions).map(d => ({
        id: d.id, name: d.name, group: d.group, unit: d.unit,
        values: design.periods.map(p => design.cells[d.id]?.[p.key]?.value ?? null),
        statuses: design.periods.map(p => design.cells[d.id]?.[p.key]?.status ?? null),
        derived: d.kind === 'derived', optimised: d.optimise,
        inputs: d.formula?.of ?? [], formula: formulaLabel(design, d),
      })),
    };
  }
  if (records.length === 0) return null;

  const keys = columnsOf(records[0]).filter(k => !k.startsWith('_'));
  const periodKey = keys.find(k => ['period', 'quarter', 'year', 'month', 'date', 'time'].includes(k.toLowerCase()));
  const numeric = keys.filter(k => k !== periodKey && records.some(r => typeof r[k] === 'number'));
  const text = keys.filter(k => k !== periodKey && !numeric.includes(k));
  if (numeric.length === 0) return null;

  // One column per period when there is a period column, otherwise one per number column
  const periods = periodKey ? sortPeriods([...new Set(records.map(r => String(r[periodKey])))]) : numeric;
  const rows = new Map<string, TableRow>();
  records.forEach((rec, i) => {
    const labels = text.map(k => String(rec[k] ?? '')).filter(Boolean);
    (periodKey ? numeric : ['']).forEach(metric => {
      const name = [...labels, ...(metric && (numeric.length > 1 || labels.length === 0) ? [metric] : [])].join(' · ') || `Row ${i + 1}`;
      const row = rows.get(name) ?? {
        id: name, name, group: labels.length > 1 ? labels[0] : 'Your data', unit: '',
        values: periods.map(() => null), statuses: periods.map(() => null), derived: false, optimised: true, inputs: [], formula: null,
      };
      const put = (column: string, v: unknown) => {
        const at = periods.indexOf(column);
        if (at < 0 || typeof v !== 'number') return;
        row.values[at] = (row.values[at] ?? 0) + v;
        row.statuses[at] = 'file';
      };
      if (periodKey) put(String(rec[periodKey]), rec[metric]);
      else numeric.forEach(k => put(k, rec[k]));
      rows.set(name, row);
    });
  });
  return { source: 'records', periods: periods.map(key => ({ key, label: periodLabel(key) })), rows: [...rows.values()] };
}

/** The total of every period in uploaded records. */
export function recordTotals(records: Record<string, unknown>[]): { period: string; value: number }[] {
  const m = tableModel(null, records);
  return m ? m.periods.map((p, i) => ({ period: p.key, value: m.rows.reduce((a, r) => a + (r.values[i] ?? 0), 0) })) : [];
}

/** Growth over the filled part of a row, and the average per period. Null when it cannot be worked out. */
export function growthOf(values: (number | null)[]): { total: number; perPeriod: number | null } | null {
  const at = values.map((v, i) => (v == null ? -1 : i)).filter(i => i >= 0);
  if (at.length < 2) return null;
  const first = values[at[0]]!, last = values[at[at.length - 1]]!;
  if (first === 0) return null;
  const steps = at[at.length - 1] - at[0];
  return { total: (last / first - 1) * 100, perPeriod: first > 0 && last > 0 ? ((last / first) ** (1 / steps) - 1) * 100 : null };
}
