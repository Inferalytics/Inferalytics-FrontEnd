import type { WorldModel } from '../types/api.ts';
import { fmtNum, fmtPct, pctNum, STRATEGY_NAME } from '../components/v4/format.ts';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The server stores times in UTC; one without a zone is read as UTC too, not as local time. */
function parseTime(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const s = /[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`;
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
}

/** "Run today, 19:04", "Run yesterday, 09:12", "Run 14 Dec, 19:04", "Run 3 Mar 2025": in the reader's own time. */
export function whenRun(iso: string | null | undefined, now: Date = new Date()): string | null {
  const d = parseTime(iso);
  if (!d) return null;
  const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((day(now) - day(d)) / 86_400_000);
  if (days === 0) return `Run today, ${time}`;
  if (days === 1) return `Run yesterday, ${time}`;
  if (d.getFullYear() !== now.getFullYear()) return `Run ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
  return `Run ${d.getDate()} ${MONTHS[d.getMonth()]}, ${time}`;
}

/** The same without "Run", for a column headed Run: "Today, 19:04", "14 Dec, 19:04". */
export function runShort(iso: string | null | undefined, now: Date = new Date()): string | null {
  const w = whenRun(iso, now)?.slice(4);
  return w ? w[0].toUpperCase() + w.slice(1) : null;
}

/** Full date and time for a hover. */
export function runTitle(iso: string | null | undefined): string | undefined {
  const d = parseTime(iso);
  return d ? d.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : undefined;
}

/**
 * How a scenario's goal differs from the one run before it: "Goal +2 pts vs S3", "Same goal as S3".
 * Targets are fractions (0.12 = 12%); the difference is in percentage points.
 */
export function goalChange(target: number | null | undefined, prevTarget: number | null | undefined, prevNumber: number | null | undefined): string | null {
  if (target == null || prevTarget == null || prevNumber == null || !isFinite(target) || !isFinite(prevTarget)) return null;
  const pts = Math.round((target - prevTarget) * 1000) / 10;
  if (pts === 0) return `Same goal as S${prevNumber}`;
  const n = Number.isInteger(pts) ? String(Math.abs(pts)) : Math.abs(pts).toFixed(1);
  return `Goal ${pts > 0 ? '+' : '−'}${n} pt${Math.abs(pts) === 1 ? '' : 's'} vs S${prevNumber}`;
}

export type ConfidenceLevel = 'High' | 'Medium' | 'Low';

/**
 * Web values carry a score: 0.7 when the number was read on the page itself, 0.5 when it came from
 * the search result's preview only. Shown as a word, never as the raw score.
 */
export function confidenceLevel(c: number | null | undefined): ConfidenceLevel | null {
  if (c == null || !isFinite(c)) return null;
  if (c >= 0.8) return 'High';
  if (c >= 0.6) return 'Medium';
  return 'Low';
}

export const CONFIDENCE_NOTE: Record<ConfidenceLevel, string> = {
  High: 'High confidence',
  Medium: 'Medium confidence: read on the source page',
  Low: 'Low confidence: taken from a search preview, check the source',
};

/**
 * One plain sentence on how the goal was reached, built from the same figures and number formats
 * as the cards above it, so the two never disagree.
 */
export function howReached(wm: WorldModel, counts: { up: number; down: number; fixed: number } | null): string | null {
  const tree = wm.world_model_tree;
  const steps = wm.optimization_result?.iterations;
  if (!tree || steps == null) return null;
  const target = pctNum(tree.target_egr_pct ?? wm.egr_target_percentage);
  const achieved = pctNum(tree.final_egr_pct ?? wm.optimization_result?.final_egr_percentage);
  const strategy = (STRATEGY_NAME[wm.growth_strategy] ?? wm.growth_strategy ?? '').toLowerCase();
  const moved = counts
    ? [counts.up && `raised ${counts.up} cell${counts.up === 1 ? '' : 's'}`, counts.down && `lowered ${counts.down}`].filter(Boolean).join(' and ')
    : '';
  const kept = counts?.fixed ? `, keeping ${counts.fixed} locked cell${counts.fixed === 1 ? '' : 's'} as they were` : '';
  const reached = wm.status === 'converged';
  return [
    `Started from a plan total of ${fmtNum(tree.original_total)}.`,
    `Using the ${strategy} strategy, ${steps} steps ${moved || 'adjusted the table'}${kept}.`,
    `Ended at ${fmtNum(tree.final_total)}, ${fmtPct(achieved, 2)} ${reached ? 'against' : 'short of'} a goal of ${fmtPct(target, 1)}.`,
  ].join(' ');
}
