import React, { useEffect, useMemo, useState, startTransition } from 'react';
import { ArrowRight, BarChart3, Check, GitCompare, Layers, TrendingUp } from 'lucide-react';
import { useStore } from '../../../store/useStore';
import type { WorldModel, StoredOptimizationScenario, OptimizationCompareResponse } from '../../../types/api';
import api from '../../../api';
import { useAllScenarios } from '../../../lib/scenarios';
import { scenarioLabel } from '../../../lib/scenarioRules';
import { useGo } from '../../../lib/links';
import { goalChange, runTitle, whenRun } from '../../../lib/runInfo';
import { AskButton } from '../../v4/AskButton';
import WorldModelCompareView from '../../chat/WorldModelCompareView';
import { useRestoreWorldModels } from '../../../lib/useRestoreWorldModels';
import { treeRows, perPeriod, type ResultRow } from '../../v4/ResultsViews';
import { fmtNum, fmtDelta, fmtPct, pctNum, STRATEGY_NAME, STRATEGY_DESC, SERIES } from '../../v4/format';

/* ── share of the total change per row / per period, for one scenario ── */
function shares(wm: WorldModel, by: 'row' | 'period', keys: string[]) {
  const tree = wm.world_model_tree;
  if (!tree) return [];
  const rows = treeRows(tree);
  const parts = new Map<string, number>();
  if (by === 'row') rows.forEach(r => parts.set(r.label, (parts.get(r.label) ?? 0) + Math.abs(r.delta)));
  else perPeriod(rows.flatMap(r => r.points)).forEach(p => parts.set(p.period, Math.abs(p.final - p.original)));
  const total = [...parts.values()].reduce((a, b) => a + b, 0) || 1;
  const main = keys.map(k => ({ key: k, share: (parts.get(k) ?? 0) / total }));
  const rest = 1 - main.reduce((a, b) => a + b.share, 0);
  return rest > 0.005 ? [...main, { key: 'Other rows', share: rest }] : main;
}

function StrategyDistribution({ models }: { models: WorldModel[] }) {
  const [by, setBy] = useState<'row' | 'period'>('row');
  const [tip, setTip] = useState<{ x: number; y: number; text: string } | null>(null);
  // the five biggest rows (by change, across scenarios) get their own colour
  const keys = useMemo(() => {
    const sum = new Map<string, number>();
    models.forEach(m => {
      const tree = m.world_model_tree;
      if (!tree) return;
      if (by === 'row') treeRows(tree).forEach(r => sum.set(r.label, (sum.get(r.label) ?? 0) + Math.abs(r.delta)));
      else perPeriod(treeRows(tree).flatMap(r => r.points)).forEach(p => sum.set(p.period, (sum.get(p.period) ?? 0) + Math.abs(p.final - p.original)));
    });
    const sorted = [...sum.entries()].sort((a, b) => b[1] - a[1]).map(e => e[0]);
    return by === 'row' ? sorted.slice(0, 5) : sorted.sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).slice(0, 8);
  }, [models, by]);
  const colour = (k: string, i: number) => (k === 'Other rows' ? '#D5DCE8' : by === 'row' ? SERIES[i % SERIES.length] : `hsl(${212 - i * 9} ${70 - i * 4}% ${38 + i * 6}%)`);

  return (
    <div className="v-card p-4" data-testid="strategy-dist">
      <div className="flex items-start justify-between gap-3 flex-wrap mb-3">
        <div>
          <div className="v-sec-h">Where each strategy puts the change</div>
          <div className="v-sec-s">Same goal, shared out differently. Hover a segment for its share.</div>
        </div>
        <div className="v-seg">
          <button aria-pressed={by === 'row'} onClick={() => setBy('row')}>By row</button>
          <button aria-pressed={by === 'period'} onClick={() => setBy('period')}>By period</button>
        </div>
      </div>
      <div className="flex flex-col gap-2.5">
        {models.map(m => {
          const segs = shares(m, by, keys);
          return (
            <div key={m.scenario_id} className="grid grid-cols-1 sm:grid-cols-[minmax(110px,180px)_1fr] gap-x-3 gap-y-1 items-center">
              <div className="min-w-0">
                <div className="text-[13px] font-semibold text-ink truncate">{STRATEGY_NAME[m.growth_strategy] ?? m.growth_strategy}</div>
                <div className="text-[11.5px] text-faint truncate">S{m.scenario_number} · {m.egr_target_percentage}</div>
              </div>
              <div key={by} className="v-grow-x flex h-6 rounded-md overflow-hidden bg-line2">
                {segs.map((s, i) => (
                  <span
                    key={s.key}
                    style={{ width: `${s.share * 100}%`, background: colour(s.key, i) }}
                    className="v-bar-move h-full border-r border-white/70 last:border-r-0"
                    onMouseMove={e => setTip({ x: e.clientX, y: e.clientY, text: `${s.key}: ${Math.round(s.share * 100)}% of the change` })}
                    onMouseLeave={() => setTip(null)}
                  />
                ))}
              </div>
            </div>
          );
        })}
      </div>
      <div className="v-legend mt-3">
        {[...keys, 'Other rows'].map((k, i) => <span key={k}><i style={{ background: colour(k, i) }} />{k}</span>)}
      </div>
      {tip && <div className="v-tip" style={{ left: tip.x + 12, top: tip.y + 12 }}>{tip.text}</div>}
    </div>
  );
}

/* ── two scenarios, row by row ── */
function CompareTwo({ a, b }: { a: WorldModel; b: WorldModel }) {
  const ra = a.world_model_tree ? treeRows(a.world_model_tree) : [];
  const rb = b.world_model_tree ? treeRows(b.world_model_tree) : [];
  const map = new Map<string, { a?: ResultRow; b?: ResultRow }>();
  ra.forEach(r => map.set(r.id, { ...(map.get(r.id) ?? {}), a: r }));
  rb.forEach(r => map.set(r.id, { ...(map.get(r.id) ?? {}), b: r }));
  const rows = [...map.entries()].map(([id, v]) => ({ id, label: v.a?.label ?? v.b?.label ?? '', diff: (v.b?.final ?? 0) - (v.a?.final ?? 0), a: v.a?.final ?? 0, b: v.b?.final ?? 0 }))
    .sort((x, y) => Math.abs(y.diff) - Math.abs(x.diff));
  const max = Math.max(1, ...rows.map(r => Math.abs(r.diff)));
  const ta = a.world_model_tree?.final_total ?? 0, tb = b.world_model_tree?.final_total ?? 0;
  return (
    <div className="v-fade-in v-card p-4" data-testid="compare-two">
      <div className="flex items-start justify-between gap-3 flex-wrap mb-3">
        <div>
          <div className="v-sec-h">S{b.scenario_number} vs S{a.scenario_number}, row by row</div>
          <div className="v-sec-s">Bars show how much higher or lower each row ends in S{b.scenario_number} ({STRATEGY_NAME[b.growth_strategy]}) than in S{a.scenario_number} ({STRATEGY_NAME[a.growth_strategy]}).</div>
        </div>
        <div className="text-right">
          <div className="v-label">Total difference</div>
          <div className={`text-[17px] font-bold tabular-nums ${tb - ta >= 0 ? 'text-btn' : 'text-[#B8561F]'}`}>{fmtDelta(tb - ta)}</div>
        </div>
      </div>
      <div className="flex flex-col max-w-[760px]">
        {rows.map(r => {
          const w = (Math.abs(r.diff) / max) * 50;
          const pos = r.diff >= 0;
          return (
            <div key={r.id} className="grid grid-cols-[minmax(120px,200px)_1fr_80px] gap-3 items-center py-1.5 border-b border-line2 last:border-b-0 text-[13px]">
              <span className="truncate text-ink" title={r.label}>{r.label}</span>
              <span className="relative h-4">
                <span className="absolute left-1/2 top-[-4px] bottom-[-4px] w-px bg-line" />
                <span className={`absolute top-0 bottom-0 rounded-[3px] v-grow-x ${pos ? '' : 'neg'}`} style={{ left: pos ? '50%' : `${50 - w}%`, width: `${Math.max(w, r.diff ? 0.6 : 0)}%`, background: pos ? 'var(--blue)' : '#E07B39' }} />
              </span>
              <span className={`text-right tabular-nums font-semibold ${pos ? 'text-btn' : 'text-[#B8561F]'}`}>{fmtDelta(r.diff)}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ── two scenarios by their stored summary, when row by row values are not available for both ── */
function CompareStored({ a, b }: { a: number; b: number }) {
  const batch = useStore(s => s.activeBatchId);
  const key = `${batch}:${a}:${b}`;
  const [got, setGot] = useState<{ key: string; data: OptimizationCompareResponse | null } | null>(null);
  useEffect(() => {
    let off = false;
    api.compareScenarios(a, b).then(data => { if (!off) setGot({ key, data }); }).catch(() => { if (!off) setGot({ key, data: null }); });
    return () => { off = true; };
  }, [a, b, key]);
  const data = got?.key === key ? got.data : undefined;
  if (data === undefined) return <div className="v-card p-6 grid place-items-center" role="status" aria-label="Comparing"><span className="v-spin" /></div>;
  if (data === null) return <div className="v-card p-4 text-[13px] text-ink-muted">Could not compare these two. Please try again.</div>;
  const { scenario_a: x, scenario_b: y } = data;
  const name = (v: unknown) => (typeof v === 'string' ? STRATEGY_NAME[v] ?? v : '—');
  const why = (v: StoredOptimizationScenario) => (typeof v.parameters?.reasoning_summary === 'string' ? v.parameters.reasoning_summary : null);
  const lines: [string, React.ReactNode, React.ReactNode][] = [
    ['Target', x.target_egr_percentage ?? '—', y.target_egr_percentage ?? '—'],
    ['Reached', x.final_egr_percentage ?? '—', y.final_egr_percentage ?? '—'],
    ['Strategy', name(x.parameters?.growth_strategy), name(y.parameters?.growth_strategy)],
    ['Steps', x.iterations ?? '—', y.iterations ?? '—'],
    ['Locked cells', x.fixed_indices_count ?? 0, y.fixed_indices_count ?? 0],
  ];
  const same = data.delta_egr !== null && Math.abs(data.delta_egr) < 5e-5;
  return (
    <div className="v-fade-in v-card p-4" data-testid="compare-stored">
      <div className="flex items-start justify-between gap-3 flex-wrap mb-2">
        <div>
          <div className="v-sec-h">S{x.scenario_number} vs S{y.scenario_number}</div>
          <div className="v-sec-s">{same ? 'Both reach the same growth.' : `S${data.winner} reaches more growth.`} Row by row values are kept for the latest scenario only; rebuild an earlier one to compare rows.</div>
        </div>
        {data.delta_egr !== null && !same && (
          <div className="text-right"><div className="v-label">Difference</div><div className="text-[17px] font-bold tabular-nums text-btn">{Math.abs(data.delta_egr * 100).toFixed(2)} pp</div></div>
        )}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full max-w-[760px] text-[13px]">
          <thead><tr className="text-left text-[12px] text-faint">
            <th className="py-1.5 pr-3 font-semibold w-[120px]" />
            {[x, y].map(v => <th key={v.scenario_number} className="py-1.5 pr-3 font-semibold text-ink">S{v.scenario_number} · {scenarioLabel(v)}</th>)}
          </tr></thead>
          <tbody>
            {lines.map(([label, l, r]) => (
              <tr key={label} className="border-t border-line2">
                <td className="py-2 pr-3 text-ink-muted">{label}</td>
                <td className="py-2 pr-3 tabular-nums text-ink">{l}</td>
                <td className={`py-2 pr-3 tabular-nums ${String(l) !== String(r) ? 'font-semibold text-btn' : 'text-ink'}`}>{r}</td>
              </tr>
            ))}
            {(why(x) || why(y)) && (
              <tr className="border-t border-line2 align-top">
                <td className="py-2 pr-3 text-ink-muted">Why</td>
                <td className="py-2 pr-4 text-ink-muted leading-relaxed">{why(x) ?? '—'}</td>
                <td className="py-2 pr-3 text-ink-muted leading-relaxed">{why(y) ?? '—'}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function ScenariosPage() {
  const go = useGo();
  const { worldModels, activeBatchId, stored: storedAll, syncing } = useStore();
  useRestoreWorldModels();
  const models = useMemo(
    () => (activeBatchId ? worldModels.filter(w => w.batch_id === activeBatchId) : worldModels).slice().sort((a, b) => a.scenario_number - b.scenario_number),
    [worldModels, activeBatchId],
  );
  // Scenarios are picked by number, so ones from earlier sessions can be picked too
  const [picked, setPicked] = useState<number[]>([]);

  const stored = storedAll?.batchId === activeBatchId ? storedAll.optimization : [];
  const loadedNumbers = new Set(models.map(m => m.scenario_number));
  const storedOnly = stored.filter(s => !loadedNumbers.has(s.scenario_number)).sort((a, b) => a.scenario_number - b.scenario_number);
  const total = models.length + storedOnly.length;
  const pick = (n: number) => setPicked(p => (p.includes(n) ? p.filter(x => x !== n) : [...p.slice(-1), n]));
  const pair = picked.length === 2 ? [...picked].sort((x, y) => x - y) : null;
  const pairModels = pair ? pair.map(n => models.find(m => m.scenario_number === n && m.world_model_tree)) : [];
  // Running the same goal twice gives the same answer: say so on the later one
  const sameAs = (sc: StoredOptimizationScenario) => stored.find(o => o.scenario_number < sc.scenario_number && o.final_egr === sc.final_egr
    && o.iterations === sc.iterations && o.parameters?.growth_strategy === sc.parameters?.growth_strategy)?.scenario_number;
  // Each card says how its goal differs from the scenario before it, and when it was run
  const targets = new Map<number, number>();
  stored.forEach(o => { if (o.target_egr != null) targets.set(o.scenario_number, o.target_egr); });
  models.forEach(m => { if (m.egr_target != null) targets.set(m.scenario_number, m.egr_target); });
  const numbers = [...targets.keys()].sort((x, y) => x - y);
  const runAt = new Map(stored.map(o => [o.scenario_number, o.created_at]));
  const cardMeta = (n: number) => {
    const prev = numbers.filter(x => x < n).pop();
    const change = goalChange(targets.get(n), prev == null ? null : targets.get(prev), prev);
    const when = whenRun(runAt.get(n));
    if (!change && !when) return null;
    return (
      <div className="flex items-center gap-x-2 gap-y-0.5 flex-wrap text-[12px] text-ink-muted" data-testid="scenario-meta">
        {change && <span data-testid="scenario-change">{change}</span>}
        {change && when && <span aria-hidden="true" className="text-faint">·</span>}
        {when && <span title={runTitle(runAt.get(n))} data-testid="scenario-run">{when}</span>}
      </div>
    );
  };
  const pickButton = (n: number) => {
    const on = picked.includes(n);
    return (
      <button className={`v-btn sm ml-auto ${on ? 'primary' : 'ghost'}`} onClick={() => pick(n)} aria-pressed={on} data-testid="pick-compare">
        {on ? <Check /> : <GitCompare />}{on ? 'Picked' : 'Compare'}
      </button>
    );
  };
  const { all, best } = useAllScenarios();
  // The charts below the cards are heavy: let the page open first, then draw them without blocking it
  const [chartsReady, setChartsReady] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => startTransition(() => setChartsReady(true)), 350);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div className="flex h-full min-h-0" data-testid="scenarios-view">
      <div className="v-end flex-1 min-w-0 overflow-y-auto custom-scrollbar px-5 pt-4 pb-10 flex flex-col gap-4" style={{ containerType: 'inline-size' }}>
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <h2 className="v-h">Scenarios</h2>
            <div className="v-sec-s mt-0.5">{total
                ? `${total} way${total === 1 ? '' : 's'} to reach a goal${total > 1 ? ' · pick two to compare' : ''}`
                : 'Each goal you set becomes a scenario'}</div>
          </div>
          <button className="v-btn primary sm" onClick={() => go('table')}><TrendingUp />New scenario</button>
        </div>

        {total === 0 && syncing ? (
          <div className="v-stg flex-1 flex items-center justify-center py-20" style={{ animationDelay: '150ms' }} role="status" aria-label="Loading scenarios"><span className="v-spin" style={{ width: 24, height: 24, borderWidth: 3 }} /></div>
        ) : total === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center py-20 gap-2">
            <div className="w-12 h-12 rounded-xl bg-tint text-btn grid place-items-center mb-1"><Layers className="h-6 w-6" /></div>
            <div className="text-[17px] font-semibold text-ink">No scenarios yet</div>
            <p className="text-[13.5px] text-ink-muted max-w-sm">Set a growth goal on your table. Try another strategy or target to get a second scenario to compare.</p>
            <button className="v-btn primary mt-2" onClick={() => go('table')}>Go to the table<ArrowRight /></button>
          </div>
        ) : (
          <>
            <div className="grid gap-3 items-start" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 280px), 1fr))' }}>
              {models.map(m => {
                const tree = m.world_model_tree;
                const on = picked.includes(m.scenario_number);
                const achieved = pctNum(m.optimization_result?.final_egr_percentage ?? tree?.final_egr_pct);
                return (
                  <div key={m.scenario_id} className={`v-fade-in v-card p-4 flex flex-col gap-2.5 transition-shadow ${on ? 'ring-2 ring-blue/60' : ''}`} data-testid="scenario-card">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="v-tag blue">S{m.scenario_number}</span>
                      <span className="v-tag">{STRATEGY_NAME[m.growth_strategy] ?? m.growth_strategy}</span>
                      {best?.scenario_number === m.scenario_number && total > 1 && <span className="v-tag ok">Best result</span>}
                      {m.status !== 'converged' && <span className="v-tag amber">Not reached</span>}
                    </div>
                    <div className="text-[14.5px] font-semibold text-ink leading-snug">{scenarioLabel(m)}</div>
                    <div className="text-[12.5px] text-ink-muted">{STRATEGY_DESC[m.growth_strategy] ?? ''}</div>
                    {cardMeta(m.scenario_number)}
                    <div className="grid grid-cols-3 gap-2 pt-1">
                      <div><div className="v-label">Target</div><div className="text-[14px] font-semibold tabular-nums">{m.egr_target_percentage}</div></div>
                      <div><div className="v-label">Reached</div><div className={`text-[14px] font-semibold tabular-nums ${m.status === 'converged' ? 'text-ok' : 'text-warn'}`}>{fmtPct(achieved, 2)}</div></div>
                      <div><div className="v-label">Result</div><div className="text-[14px] font-semibold tabular-nums">{fmtNum(tree?.final_total)}</div></div>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap pt-2.5 border-t border-line2">
                      <button className="v-btn sec sm" onClick={() => go('results', { scenario: m.scenario_id })}><BarChart3 />Results</button>
                      {total > 1 && pickButton(m.scenario_number)}
                    </div>
                  </div>
                );
              })}
              {storedOnly.map(sc => {
                const strategy = typeof sc.parameters?.growth_strategy === 'string' ? sc.parameters.growth_strategy as string : null;
                return (
                  <div key={`stored-${sc.scenario_number}`} className={`v-fade-in v-card p-4 flex flex-col gap-2.5 transition-shadow ${picked.includes(sc.scenario_number) ? 'ring-2 ring-blue/60' : ''}`} data-testid="stored-scenario-card">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="v-tag blue">S{sc.scenario_number}</span>
                      {strategy && <span className="v-tag">{STRATEGY_NAME[strategy] ?? strategy}</span>}
                      {best?.scenario_number === sc.scenario_number && total > 1 && <span className="v-tag ok">Best result</span>}
                      <span className="v-tag" title="Row values are kept for the newest scenario only">Summary only</span>
                      {sameAs(sc) && <span className="v-tag" title="Same goal, strategy and result">Same as S{sameAs(sc)}</span>}
                      {sc.converged === false && <span className="v-tag amber">Not reached</span>}
                    </div>
                    <div className="text-[14.5px] font-semibold text-ink leading-snug">{scenarioLabel(sc)}</div>
                    {strategy && <div className="text-[12.5px] text-ink-muted">{STRATEGY_DESC[strategy] ?? ''}</div>}
                    {cardMeta(sc.scenario_number)}
                    <div className="grid grid-cols-3 gap-2 pt-1">
                      <div><div className="v-label">Target</div><div className="text-[14px] font-semibold tabular-nums">{sc.target_egr_percentage ?? '—'}</div></div>
                      <div><div className="v-label">Reached</div><div className={`text-[14px] font-semibold tabular-nums ${sc.converged ? 'text-ok' : 'text-warn'}`}>{sc.final_egr_percentage ?? '—'}</div></div>
                      <div><div className="v-label">Steps</div><div className="text-[14px] font-semibold tabular-nums">{sc.iterations ?? '—'}</div></div>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap pt-2.5 border-t border-line2">
                      <AskButton message={`Rebuild scenario ${sc.scenario_number} so I can see its results`} icon={<TrendingUp />} title="Row by row results are not stored. The advisor works them out again.">Rebuild results</AskButton>
                      {total > 1 && pickButton(sc.scenario_number)}
                    </div>
                  </div>
                );
              })}
            </div>

            {total > 1 && !pair && (
              <div className="text-[13px] text-faint">{picked.length === 1 ? `S${picked[0]} picked. Pick one more.` : 'Pick two scenarios to see them side by side.'}</div>
            )}
            {pair && (pairModels[0] && pairModels[1]
              ? <CompareTwo key={pair.join()} a={pairModels[0]} b={pairModels[1]} />
              : <CompareStored key={pair.join()} a={pair[0]} b={pair[1]} />)}

            {models.some(m => m.world_model_tree) && <StrategyDistribution models={models.filter(m => m.world_model_tree)} />}

            {all.length > 1 && (
              <div className="flex flex-col gap-2">
                <div className="v-sec-h pt-2">All scenarios side by side</div>
                {chartsReady ? <div className="v-fade-in"><WorldModelCompareView worldModels={all} /></div> : <div className="min-h-[420px]" aria-busy="true" />}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
