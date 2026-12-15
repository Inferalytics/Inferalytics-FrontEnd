import type { DatasetDesign, DesignCellEdit } from '../types/api.ts';
import { columnsOf } from './columns.ts';
import { periodLabel } from './periods.ts';

const norm = (v: unknown) => String(v ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
const toNumber = (v: unknown) => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = String(v ?? '').replace(/[$€£,%\s]/g, '');
  return s !== '' && Number.isFinite(Number(s)) ? Number(s) : null;
};

/**
 * Where a file disagrees with values the user typed into the table. The server keeps typed values
 * over file values, so without saying so a newer file would seem to have been ignored.
 */
export function typedConflicts(design: DatasetDesign, rows: Record<string, unknown>[]): DesignCellEdit[] {
  if (!rows.length) return [];
  const dims = new Map(design.dimensions.filter(d => d.kind === 'input').map(d => [norm(d.name), d]));
  const periodOf = new Map(design.periods.flatMap(p => [[norm(p.key), p.key], [norm(p.label), p.key], [norm(periodLabel(p.key)), p.key]] as [string, string][]));
  const period = (v: unknown) => periodOf.get(norm(v)) ?? periodOf.get(norm(periodLabel(String(v ?? ''))));
  const cols = columnsOf(rows[0]);
  const nameCol = cols.find(c => rows.some(r => dims.has(norm(r[c]))));
  if (!nameCol) return [];

  const found: DesignCellEdit[] = [];
  const check = (name: unknown, key: string | undefined, raw: unknown) => {
    const dim = dims.get(norm(name)), value = toNumber(raw);
    const cell = dim && key ? design.cells[dim.id]?.[key] : undefined;
    if (dim && key && value !== null && cell?.status === 'user' && cell.value !== value) found.push({ dimension: dim.id, period: key, value });
  };
  const wide = cols.filter(c => c !== nameCol && period(c));
  if (wide.length) rows.forEach(r => wide.forEach(c => check(r[nameCol], period(c), r[c])));
  else {
    const periodCol = cols.find(c => c !== nameCol && rows.every(r => period(r[c])));
    const valueCol = cols.find(c => c !== nameCol && c !== periodCol && rows.every(r => toNumber(r[c]) !== null));
    if (periodCol && valueCol) rows.forEach(r => check(r[nameCol], period(r[periodCol]), r[valueCol]));
  }
  return found;
}
