import type { ForecastScenarioResult, ForecastScenariosResponse } from '../types/api.ts';
import { parsePeriod, periodLabel, periodsBetween, sortPeriods } from './periods.ts';

export interface HistoryPoint { period: string; value: number }

/**
 * History with one total per period. The server sends every cell row by row (rows × periods)
 * and the range separately; older replies carry { start_period, end_period, values }.
 */
export function historyOf(data: ForecastScenariosResponse): HistoryPoint[] {
  const h = data.historical_values;
  if (!h) return [];
  const range = Array.isArray(h) ? data.metadata?.data_range : { start_time: h.start_period, end_time: h.end_period };
  const cells = Array.isArray(h) ? h : h.values;
  const periods = periodsBetween(range?.start_time, range?.end_time);
  const n = periods.length;
  if (!n || !cells?.length || cells.length % n !== 0) return [];
  return periods.map((period, i) => {
    let sum = 0;
    for (let r = 0; r < cells.length / n; r++) sum += Number(cells[r * n + i]) || 0;
    return { period, value: Math.round(sum * 1000) / 1000 };
  });
}

/** Newest run of every period and case, oldest period first. */
export function newestForecasts(all: ForecastScenarioResult[]): ForecastScenarioResult[] {
  const newest = new Map<string, ForecastScenarioResult>();
  withCases(all).forEach(s => {
    const key = `${periodLabel(s.target_period)}|${caseName(s)}`;
    const had = newest.get(key);
    if (!had || s.scenario_number > had.scenario_number) newest.set(key, s);
  });
  const list = [...newest.values()];
  const order = sortPeriods([...new Set(list.map(s => s.target_period))]);
  return list.sort((a, b) => order.indexOf(a.target_period) - order.indexOf(b.target_period) || b.forecasted_value - a.forecasted_value);
}

const CASES = ['Base Case', 'Conservative', 'Aggressive'];
const knownCase = (s: { scenario_label?: string | null }) => CASES.find(c => (s.scenario_label ?? '').toLowerCase().includes(c.toLowerCase()));
export const caseName = (s: { scenario_label?: string | null; scenario_number: number }) =>
  knownCase(s) ?? ((s.scenario_label ?? '').replace(/^Scenario\s*\d+\s*[-—–:]\s*/i, '').trim() || `Forecast ${s.scenario_number}`);

/**
 * A forecast made as part of a whole scenario carries that scenario's name ("Catch-up 14%") and no case.
 * Lying between the conservative and the aggressive one of its period, it is the base case.
 */
function withCases(all: ForecastScenarioResult[]): ForecastScenarioResult[] {
  return all.map(s => {
    if (knownCase(s)) return s;
    const of = (c: string) => all.filter(o => knownCase(o) === c && o.target_period === s.target_period && o.comparison_value === s.comparison_value).map(o => o.forecasted_value);
    const low = of('Conservative'), high = of('Aggressive');
    const between = low.some(v => v < s.forecasted_value) && high.some(v => v > s.forecasted_value);
    return between ? { ...s, scenario_label: 'Base Case' } : s;
  });
}

/** The period of the history a forecast was compared with, or null when its number is not in the history any more. */
export function comparedWith(s: ForecastScenarioResult, history: HistoryPoint[]): string | null {
  const same = (a: number, b: number) => Math.abs(a - b) <= Math.max(0.01, Math.abs(b) * 0.001);
  const hits = history.filter(h => same(s.comparison_value, h.value));
  // the server names every period as a quarter, so its label only counts for quarterly history
  return (hits.find(h => h.period === s.comparison_period) ?? hits[hits.length - 1])?.period ?? null;
}

/** True when a forecast was worked out from other numbers than the table holds now. */
export const isOutdated = (s: ForecastScenarioResult, history: HistoryPoint[]) =>
  history.length > 0 && s.comparison_value != null && comparedWith(s, history) === null;

/** The forecast to show first: the base case of the most recently forecast period, or the newest run. */
export function leadForecast(list: ForecastScenarioResult[]): ForecastScenarioResult | null {
  if (!list.length) return null;
  const kept = newestForecasts(list);
  const newest = kept.reduce((a, b) => (b.scenario_number > a.scenario_number ? b : a));
  return kept.find(s => s.target_period === newest.target_period && caseName(s) === 'Base Case') ?? newest;
}

/** Periods after the history up to the furthest forecast, so the chart keeps time to scale. */
export function periodsAhead(history: HistoryPoint[], targets: string[]): string[] {
  const sorted = sortPeriods([...new Set(targets)]);
  const last = history[history.length - 1]?.period;
  const furthest = sorted[sorted.length - 1];
  if (!last || !furthest || parsePeriod(last)?.type !== parsePeriod(furthest)?.type) return sorted;
  const between = periodsBetween(last, furthest).slice(1);
  return between.length ? between : sorted;
}
