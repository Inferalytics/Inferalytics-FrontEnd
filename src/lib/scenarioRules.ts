import type { WorldModel } from '../types/api.ts';

/** "Scenario 2 — Catch-up 14%" → "Catch-up 14%": the number is always shown next to it. */
export const scenarioLabel = (s: { scenario_label?: string | null; scenario_number: number }) =>
  (s.scenario_label ?? '').replace(/^Scenario\s*\d+\s*[-—–:]\s*/i, '').trim() || `Scenario ${s.scenario_number}`;

/**
 * The same rule the server uses for its recommendation, so every screen names the same scenario:
 * when all solved scenarios meet their goal the highest growth wins, otherwise the one closest to its goal.
 */
export function bestScenario(list: WorldModel[]): WorldModel | null {
  const solved = list.filter(w => w.optimization_result?.converged);
  if (!solved.length) return null;
  const growth = (w: WorldModel) => w.optimization_result.final_egr ?? 0;
  const gap = (w: WorldModel) => Math.abs(growth(w) - (w.egr_target ?? 0));
  const allMet = solved.every(w => gap(w) <= 0.0001 + 1e-9);
  const sorted = [...solved].sort((a, b) => a.scenario_number - b.scenario_number);
  return sorted.reduce((a, b) => {
    if (allMet) return growth(b) > growth(a) + 1e-9 ? b : a;
    return gap(b) < gap(a) - 1e-9 || (Math.abs(gap(b) - gap(a)) <= 1e-9 && growth(b) > growth(a)) ? b : a;
  });
}
