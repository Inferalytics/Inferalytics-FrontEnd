import { scenarioLabel } from '../../lib/scenarioRules';
import React from 'react';
import { ArrowRight, Check, Gauge, Scale, SlidersHorizontal, Table2, X } from 'lucide-react';
import type { WorldModel } from '../../types/api';
import { cellCounts, treeRows } from '../v4/ResultsViews';
import { STRATEGY_DESC, STRATEGY_NAME } from '../v4/format';
import { periodLabel, sortPeriods } from '../../lib/periods';
import { useGo } from '../../lib/links';
import { howReached } from '../../lib/runInfo';

/**
 * How one scenario was solved: what went in, the strategy, the solver and what came out,
 * followed by the reasons recorded for each choice. Everything shown is stored with the scenario.
 */
export default function WorldModelGraph({ worldModel: wm }: { worldModel: WorldModel }) {
  const go = useGo();
  const opt = wm.optimization_result;
  const { ds_decision: ds, de_decision: de, distribution_difference: dist, comparison: cmp, world_model_tree: tree } = wm;
  const reached = wm.status === 'converged';
  const counts = tree ? cellCounts(tree) : null;
  const rows = tree ? treeRows(tree) : [];
  const periods = sortPeriods([...new Set(rows.flatMap(r => r.points.map(p => p.column)))].filter(Boolean));
  const how = howReached(wm, counts);
  const signed = (v: number) => `${v >= 0 ? '+' : ''}${(v * 100).toFixed(1)}%`;

  const steps = [
    {
      icon: Table2, title: 'Your table', go: () => go('table'),
      value: counts ? `${counts.total} cells` : 'Your data',
      note: [
        periods.length > 1 && `${periodLabel(periods[0])} to ${periodLabel(periods[periods.length - 1])}`,
        counts && counts.fixed > 0 && `${counts.fixed} locked`,
      ].filter(Boolean).join(' · ') || `${rows.length} rows`,
    },
    { icon: Scale, title: 'Strategy', go: () => go('scenarios'), value: STRATEGY_NAME[wm.growth_strategy] ?? wm.growth_strategy, note: STRATEGY_DESC[wm.growth_strategy] ?? '' },
    { icon: SlidersHorizontal, title: 'Solver', go: () => go('optimiser'), value: `${opt.iterations} steps`, note: `Newton-Raphson${opt.convergence_error != null ? ` · within ${(opt.convergence_error * 100).toFixed(3)}%` : ''}` },
    { icon: Gauge, title: 'Result', go: undefined, value: opt.final_egr_percentage, note: `Target ${wm.egr_target_percentage} · ${reached ? 'reached' : 'not reached'}` },
  ];

  return (
    <div className="flex flex-col gap-4" data-testid="how-solved">
      <div className="flex items-stretch gap-2 flex-wrap">
        {steps.map(({ icon: Icon, title, value, note, go: open }, i) => {
          const body = (
            <>
              <span className="flex items-center gap-1.5 v-label"><Icon className="h-3.5 w-3.5" />{title}</span>
              <span className={`block text-[17px] font-semibold tabular-nums mt-1 ${i === 3 ? (reached ? 'text-ok' : 'text-warn') : 'text-ink'}`}>{value}</span>
              <span className="block text-[12px] text-ink-muted leading-snug mt-0.5">{note}</span>
            </>
          );
          const cls = 'flex-1 min-w-[150px] text-left rounded-[10px] border border-line bg-white px-3.5 py-3';
          return (
            <React.Fragment key={title}>
              {i > 0 && <ArrowRight className="hidden lg:block h-4 w-4 text-faint self-center shrink-0" aria-hidden="true" />}
              {open
                ? <button className={`${cls} hover:border-btn transition-colors cursor-pointer`} onClick={open}>{body}</button>
                : <div className={cls}>{body}</div>}
            </React.Fragment>
          );
        })}
      </div>

      {how && <Note title="How the goal was reached" testId="how-reached">{how}</Note>}
      {wm.reasoning_summary && <Note title="In short">{wm.reasoning_summary}</Note>}
      {ds?.reasoning && <Note title="Why this strategy" extra={ds.data_insight}>{ds.reasoning}</Note>}
      {de?.reasoning && <Note title="How the solver was set up" extra={de.vector_modification}>{de.reasoning}</Note>}

      {dist && (
        <div className="rounded-[10px] border border-line px-4 py-3">
          <div className="v-sec-h">Compared with the previous scenario</div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-2">
            <Fact label="Average difference per cell" value={dist.mard_percentage} />
            <Fact label="Share of the largest cells" value={signed(dist.top_quartile_share_delta)} />
            <Fact label="Share of the smallest cells" value={signed(dist.bottom_quartile_share_delta)} />
          </div>
          {dist.validation_verdict && <p className="text-[12.5px] text-ink-muted mt-2">{dist.validation_verdict}</p>}
        </div>
      )}

      {cmp && cmp.scenarios.length > 1 && (
        <div className="rounded-[10px] border border-line overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="text-left text-[12px] text-faint border-b border-line2">
                <th className="px-4 py-2 font-semibold">Scenario</th>
                <th className="px-3 py-2 font-semibold text-right">Target</th>
                <th className="px-3 py-2 font-semibold text-right">Reached</th>
                <th className="px-3 py-2 font-semibold text-right">Steps</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {cmp.scenarios.map(s => (
                <tr key={s.scenario_number} className="border-t border-line2 first:border-t-0">
                  <td className="px-4 py-2 text-ink">S{s.scenario_number} · {scenarioLabel(s)}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-ink-muted">{s.target_egr_percentage}</td>
                  <td className="px-3 py-2 text-right tabular-nums font-semibold">{s.final_egr_percentage}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-ink-muted">{s.iterations}</td>
                  <td className="px-3 py-2">{s.converged ? <Check className="h-4 w-4 text-ok" aria-label="Reached" /> : <X className="h-4 w-4 text-warn" aria-label="Not reached" />}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {cmp.recommendation && <p className="px-4 py-3 border-t border-line2 text-[13px] text-ink">{cmp.recommendation.replace(/\(Scenario \d+\s*[-—–:]\s*/g, '(')}</p>}
        </div>
      )}
    </div>
  );
}

function Note({ title, children, extra, testId }: { title: string; children: React.ReactNode; extra?: string | null; testId?: string }) {
  return (
    <div className="rounded-[10px] border border-line px-4 py-3" data-testid={testId}>
      <div className="v-sec-h">{title}</div>
      <p className="text-[13.5px] text-ink leading-relaxed mt-1 max-w-[80ch]">{children}</p>
      {extra && <p className="text-[13px] text-ink-muted leading-relaxed mt-2 max-w-[80ch]">{extra}</p>}
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return <div><div className="v-label">{label}</div><div className="text-[15px] font-semibold tabular-nums">{value}</div></div>;
}
