export type FileRow = Record<string, unknown>;

/** Rows of a CSV text; numbers with $ or thousands separators become numbers. */
export function csvRows(csvText: string): FileRow[] {
  const lines = csvText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (lines.length < 2) return [];
  const cells = (line: string) => {
    const out: string[] = [];
    let current = '', quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"' && quoted && line[i + 1] === '"') { current += '"'; i++; }
      else if (ch === '"') quoted = !quoted;
      else if (ch === ',' && !quoted) { out.push(current.trim()); current = ''; }
      else current += ch;
    }
    out.push(current.trim());
    return out;
  };
  const headers = cells(lines[0]);
  return lines.slice(1).map(cells).filter(v => v.some(Boolean)).map(vals => Object.fromEntries(headers.map((h, i) => {
    const v = vals[i] ?? '', plain = v.replace(/[$,]/g, '');
    return [h, plain !== '' && !isNaN(Number(plain)) ? Number(plain) : v];
  })));
}

const isObject = (v: unknown): v is FileRow => !!v && typeof v === 'object' && !Array.isArray(v);
const asTable = (v: unknown): FileRow[] => (Array.isArray(v) && v.length > 0 && v.every(isObject) ? v : []);

/**
 * The table inside a JSON file: a list of rows, a list one level down ({ sales: [...] }),
 * or one object per row name ({ Bikes: { 2023: 5 } }). Empty when there is none.
 */
export function jsonRows(value: unknown): FileRow[] {
  if (Array.isArray(value)) return asTable(value);
  if (!isObject(value)) return [];
  const lists = Object.values(value).map(asTable).filter(l => l.length);
  if (lists.length) return lists.sort((a, b) => b.length - a.length)[0];
  const entries = Object.entries(value);
  const named = entries.filter((e): e is [string, FileRow] => isObject(e[1]) && Object.values(e[1]).every(v => !v || typeof v !== 'object'));
  return entries.length > 0 && named.length === entries.length ? named.map(([name, row]) => ({ Name: name, ...row })) : [];
}

/** Rows as CSV text, keeping the given column order. */
export function toCsv(rows: FileRow[], columns: string[]): string {
  const cell = (v: unknown) => {
    const s = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [columns, ...rows.map(r => columns.map(c => r[c]))].map(line => line.map(cell).join(',')).join('\n');
}

/** A readable reason from a failed request; the server may send a text or a list of problems. */
export function failureText(err: unknown): string {
  const e = err as { response?: { status?: number; data?: { detail?: unknown } }; message?: string } | null;
  // a server fault describes its own code, not something the user can act on
  const detail = (e?.response?.status ?? 0) >= 500 ? undefined : e?.response?.data?.detail;
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) {
    const list = detail.map(d => (d as { msg?: unknown })?.msg).filter(m => typeof m === 'string');
    if (list.length) return list.join(', ');
  }
  return !e?.response && e?.message ? e.message : 'Please check the file and try again.';
}
