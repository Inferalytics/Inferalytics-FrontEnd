/** Number formatting shared by the v4 charts. */
export function fmtNum(v: number | null | undefined, digits = 1): string {
  if (v === null || v === undefined || !isFinite(v)) return '—';
  // cents first: the server sends 866.15 in one reply and 866.1485 in another
  const a = Math.round(Math.abs(v) * 100) / 100;
  const sign = v < 0 ? '−' : '';
  if (a >= 1e12) return `${sign}${(a / 1e12).toFixed(digits)}T`;
  if (a >= 1e9) return `${sign}${(a / 1e9).toFixed(digits)}B`;
  if (a >= 1e6) return `${sign}${(a / 1e6).toFixed(digits)}M`;
  if (a >= 1e4) return `${sign}${(a / 1e3).toFixed(digits)}K`;
  return `${sign}${a.toLocaleString('en-US', { maximumFractionDigits: a < 10 ? 2 : a < 1000 ? 1 : 0 })}`;
}

export function fmtDelta(v: number | null | undefined, digits = 1): string {
  if (v === null || v === undefined || !isFinite(v)) return '—';
  return `${v > 0 ? '+' : v < 0 ? '' : '±'}${fmtNum(v, digits)}`;
}

/** "12.5%" / "+12.5%" strings from the backend → number */
export function pctNum(s: string | number | null | undefined): number {
  if (typeof s === 'number') return s;
  if (!s) return 0;
  const n = parseFloat(String(s).replace(/[^0-9.+-]/g, ''));
  return isNaN(n) ? 0 : n;
}

export function fmtPct(v: number, digits = 1, signed = true): string {
  if (!isFinite(v)) return '—';
  return `${signed && v > 0 ? '+' : ''}${v.toFixed(digits)}%`;
}

export const STRATEGY_NAME: Record<string, string> = {
  balanced: 'Balanced', leader_led: 'Leader-led', catch_up: 'Catch-up', front_loaded: 'Front-loaded', back_loaded: 'Back-loaded',
};
export const STRATEGY_DESC: Record<string, string> = {
  balanced: 'Spreads the change evenly across rows',
  leader_led: 'The largest rows carry most of the change',
  catch_up: 'Smaller rows grow faster to close the gap',
  front_loaded: 'Most of the change lands in the early periods',
  back_loaded: 'Most of the change lands in the later periods',
};

/** Series colours (prototype --s1..--s5) */
export const SERIES = ['#1076E1', '#E07B39', '#0E9F8E', '#7B55D6', '#C2417A'];
