/** Period labels as they appear in the data: FY2024, 2024, Q1_2024, Q1 2024, 2024-Q1, 2024-03, Mar 2024. */
export type PeriodType = 'yearly' | 'quarterly' | 'monthly';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

export function parsePeriod(label: string): { type: PeriodType; year: number; part: number } | null {
  const s = String(label).trim();
  let m = s.match(/^Q([1-4])[\s_-]*(\d{4})$/i);
  if (m) return { type: 'quarterly', year: +m[2], part: +m[1] };
  m = s.match(/^(\d{4})[\s_-]*Q([1-4])$/i);
  if (m) return { type: 'quarterly', year: +m[1], part: +m[2] };
  m = s.match(/^(?:FY\s*)?(\d{4})$/i);
  if (m) return { type: 'yearly', year: +m[1], part: 1 };
  m = s.match(/^(\d{4})-(\d{1,2})(?:-\d{1,2})?$/);
  if (m && +m[2] >= 1 && +m[2] <= 12) return { type: 'monthly', year: +m[1], part: +m[2] };
  m = s.match(/^([a-z]{3})[a-z]*[\s_-]+(\d{4})$/i);
  if (m && MONTHS.includes(m[1].toLowerCase())) return { type: 'monthly', year: +m[2], part: MONTHS.indexOf(m[1].toLowerCase()) + 1 };
  return null;
}

const order = (label: string) => {
  const p = parsePeriod(label);
  return p ? p.year * 12 + (p.type === 'monthly' ? p.part : p.type === 'quarterly' ? p.part * 3 : 12) : null;
};

/** Oldest first. Labels that are not periods keep their place after the ones that are. */
export function sortPeriods(labels: string[]): string[] {
  return [...labels].sort((a, b) => {
    const x = order(a), y = order(b);
    if (x == null || y == null) return x == null && y == null ? 0 : x == null ? 1 : -1;
    return x - y;
  });
}

/** The range to tell the server, or null when the labels are not periods of one kind. */
export function periodRange(labels: string[]): { start: string; end: string; type: PeriodType } | null {
  const unique = [...new Set(labels.map(String))];
  const parsed = unique.map(parsePeriod);
  if (unique.length < 2 || parsed.some(p => !p)) return null;
  const type = parsed[0]!.type;
  if (parsed.some(p => p!.type !== type)) return null;
  const sorted = sortPeriods(unique);
  // the server reads Q1_2024, not "Q1 2024"
  const key = (s: string) => {
    const p = parsePeriod(s)!;
    return type === 'quarterly' ? `Q${p.part}_${p.year}` : s.trim();
  };
  return { start: key(sorted[0]), end: key(sorted[sorted.length - 1]), type };
}

/** Every period from start to end in the server's own form (Q1_2022, FY2022, 2022-01). */
export function periodsBetween(start?: string | null, end?: string | null): string[] {
  const a = start ? parsePeriod(start) : null, b = end ? parsePeriod(end) : null;
  if (!a || !b || a.type !== b.type) return [];
  const per = a.type === 'yearly' ? 1 : a.type === 'quarterly' ? 4 : 12;
  const from = a.year * per + a.part - 1, to = b.year * per + b.part - 1;
  if (to < from || to - from > 600) return [];
  const prefix = /^FY/i.test(start!) ? 'FY' : '';
  return Array.from({ length: to - from + 1 }, (_, i) => {
    const year = Math.floor((from + i) / per), part = ((from + i) % per) + 1;
    return a.type === 'yearly' ? `${prefix}${year}` : a.type === 'quarterly' ? `Q${part}_${year}` : `${year}-${String(part).padStart(2, '0')}`;
  });
}

/** The next `count` periods after the last one given, in the same form. */
export function periodsAfter(last: string, count: number): string[] {
  const p = parsePeriod(last);
  if (!p) return [];
  const per = p.type === 'yearly' ? 1 : p.type === 'quarterly' ? 4 : 12;
  const prefix = /^FY/i.test(last) ? 'FY' : '';
  return Array.from({ length: count }, (_, i) => {
    const at = p.year * per + p.part + i, year = Math.floor(at / per), part = (at % per) + 1;
    return p.type === 'yearly' ? `${prefix}${year}` : p.type === 'quarterly' ? `Q${part}_${year}` : `${year}-${String(part).padStart(2, '0')}`;
  });
}

/** For reading: FY2024 → 2024, Q1_2024 → Q1 2024. */
export const periodLabel = (s: string) => String(s).replace(/^FY\s*(?=\d{4}$)/i, '').replace(/_/g, ' ');
