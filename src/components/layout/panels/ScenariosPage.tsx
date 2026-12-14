import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, BarChart3, Check, GitCompare, Layers, TrendingUp } from 'lucide-react';
import { useStore } from '../../../store/useStore';
import type { WorldModel, StoredOptimizationScenario } from '../../../types/api';
import api from '../../../api';
import { PREFILL_COMPOSER_EVENT } from '../TopBar';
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
              <div className="flex h-6 rounded-md overflow-hidden bg-line2">
                {segs.map((s, i) => (
                  <span
                    key={s.key}
                    style={{ width: `${s.share * 100}%`, background: colour(s.key, i) }}
                    className="h-full border-r border-white/70 last:border-r-0"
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
  const rows = [...map.values()].map(v => ({ label: v.a?.label ?? v.b?.label ?? '', diff: (v.b?.final ?? 0) - (v.a?.final ?? 0), a: v.a?.final ?? 0, b: v.b?.final ?? 0 }))
    .sort((x, y) => Math.abs(y.diff) - Math.abs(x.diff));
  const max = Math.max(1, ...rows.map(r => Math.abs(r.diff)));
  const ta = a.world_model_tree?.final_total ?? 0, tb = b.world_model_tree?.final_total ?? 0;
  return (
    <div className="v-card p-4" data-testid="compare-two">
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
            <div key={r.label} className="grid grid-cols-[minmax(120px,200px)_1fr_80px] gap-3 items-center py-1.5 border-b border-line2 last:border-b-0 text-[13px]">
              <span className="truncate text-ink" title={r.label}>{r.label}</span>
              <span className="relative h-4">
                <span className="absolute left-1/2 top-[-4px] bottom-[-4px] w-px bg-line" />
                <span className="absolute top-0 bottom-0 rounded-[3px]" style={{ left: pos ? '50%' : `${50 - w}%`, width: `${Math.max(w, r.diff ? 0.6 : 0)}%`, background: pos ? 'var(--blue)' : '#E07B39' }} />
              </span>
              <span className={`text-right tabular-nums font-semibold ${pos ? 'text-btn' : 'text-[#B8561F]'}`}>{fmtDelta(r.diff)}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function ScenariosPage() {
  const navigate = useNavigate();
  const { worldModels, activeBatchId } = useStore();
  useRestoreWorldModels();
  const models = useMemo(
    () => (activeBatchId ? worldModels.filter(w => w.batch_id === activeBatchId) : worldModels).slice().sort((a, b) => a.scenario_number - b.scenario_number),
    [worldModels, activeBatchId],
  );
  const [picked, setPicked] = useState<string[]>([]);

  // Scenarios stored on the server (earlier sessions); only their summary is kept there
  const [stored, setStored] = useState<StoredOptimizationScenario[]>([]);
  useEffect(() => {
    if (!activeBatchId) return;
    let cancelled = false;
    const load = async (attempt: number) => {
      try {
        const res = await api.listScenarios();
        if (cancelled) return;
        // the server may still be switching to this workspace: try again shortly
        if (res.batch_id !== activeBatchId) { if (attempt < 3) setTimeout(() => load(attempt + 1), 1200); return; }
        setStored(res.optimization_scenarios ?? []);
      } catch { /* the list is optional */ }
    };
    load(0);
    return () => { cancelled = true; };
  }, [activeBatchId]);
  const loadedNumbers = new Set(models.map(m => m.scenario_number));
  const storedOnly = stored.filter(s => !loadedNumbers.has(s.scenario_number)).sort((a, b) => a.scenario_number - b.scenario_number);
  const ask = (q: string) => window.dispatchEvent(new CustomEvent(PREFILL_COMPOSER_EVENT, { detail: q }));
  const batchQ = activeBatchId ? `?batch=${activeBatchId}` : '';
  const pick = (id: string) => setPicked(p => (p.includes(id) ? p.filter(x => x !== id) : [...p.slice(-1), id]));
  const pair = picked.length === 2 ? picked.map(id => models.find(m => m.scenario_id === id)!).filter(Boolean) : null;
  const pairSorted = pair && pair.length === 2 ? [...pair].sort((x, y) => x.scenario_number - y.scenario_number) : null;
  const best = models.reduce<WorldModel | null>((acc, m) => {
    if (m.status !== 'converged') return acc;
    if (!acc) return m;
    const gap = (w: WorldModel) => Math.abs(pctNum(w.optimization_result?.final_egr_percentage) - pctNum(w.egr_target_percentage));
    return gap(m) < gap(acc) || (gap(m) === gap(acc) && (m.optimization_result?.iterations ?? 99) < (acc.optimization_result?.iterations ?? 99)) ? m : acc;
  }, null);

  return (
    <div className="flex h-full min-h-0" data-testid="scenarios-view">
      <div className="flex-1 min-w-0 overflow-y-auto custom-scrollbar px-5 pt-4 pb-10 flex flex-col gap-4" style={{ containerType: 'inline-size' }}>
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <h2 className="v-h">Scenarios</h2>
            <div className="v-sec-s mt-0.5">{models.length + storedOnly.length
                ? `${models.length + storedOnly.length} way${models.length + storedOnly.length === 1 ? '' : 's'} to reach a goal${models.length > 1 ? ' · pick two to compare' : ''}`
                : 'Each goal you set becomes a scenario'}</div>
          </div>
          <button className="v-btn primary sm" onClick={() => navigate(`/dashboard/conversation${batchQ}`)}><TrendingUp />New scenario</button>
        </div>

        {models.length === 0 && storedOnly.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center py-20 gap-2">
            <div className="w-12 h-12 rounded-xl bg-tint text-btn grid place-items-center mb-1"><Layers className="h-6 w-6" /></div>
            <div className="text-[17px] font-semibold text-ink">No scenarios yet</div>
            <p className="text-[13.5px] text-ink-muted max-w-sm">Set a growth goal on your table. Try another strategy or target to get a second scenario to compare.</p>
            <button className="v-btn primary mt-2" onClick={() => navigate(`/dashboard/conversation${batchQ}`)}>Go to the table<ArrowRight /></button>
          </div>
        ) : (
          <>
            <div className="grid gap-3 items-start" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 280px), 1fr))' }}>
              {models.map(m => {
                const tree = m.world_model_tree;
                const on = picked.includes(m.scenario_id);
                const achieved = pctNum(m.optimization_result?.final_egr_percentage ?? tree?.final_egr_pct);
                return (
                  <div key={m.scenario_id} className={`v-card p-4 flex flex-col gap-2.5 transition-shadow ${on ? 'ring-2 ring-blue/60' : ''}`} data-testid="scenario-card">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="v-tag blue">S{m.scenario_number}</span>
                      <span className="v-tag">{STRATEGY_NAME[m.growth_strategy] ?? m.growth_strategy}</span>
                      {best?.scenario_id === m.scenario_id && models.length > 1 && <span className="v-tag ok">Recommended</span>}
                      {m.status !== 'converged' && <span className="v-tag amber">Not reached</span>}
                    </div>
                    <div className="text-[14.5px] font-semibold text-ink leading-snug">{m.scenario_label || `Scenario ${m.scenario_number}`}</div>
                    <div className="text-[12.5px] text-ink-muted">{STRATEGY_DESC[m.growth_strategy] ?? ''}</div>
                    <div className="grid grid-cols-3 gap-2 pt-1">
                      <div><div className="v-label">Target</div><div className="text-[14px] font-semibold tabular-nums">{m.egr_target_percentage}</div></div>
                      <div><div className="v-label">Reached</div><div className={`text-[14px] font-semibold tabular-nums ${m.status === 'converged' ? 'text-ok' : 'text-warn'}`}>{fmtPct(achieved, 2)}</div></div>
                      <div><div className="v-label">Result</div><div className="text-[14px] font-semibold tabular-nums">{fmtNum(tree?.final_total)}</div></div>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap pt-2.5 border-t border-line2">
                      <button className="v-btn sec sm" onClick={() => navigate(`/dashboard/world-model${batchQ}${batchQ ? '&' : '?'}scenario=${m.scenario_id}`)}><BarChart3 />Results</button>
                      {models.length > 1 && (
                        <button className={`v-btn sm ml-auto ${on ? 'primary' : 'ghost'}`} onClick={() => pick(m.scenario_id)} aria-pressed={on} data-testid="pick-compare">
                          {on ? <Check /> : <GitCompare />}{on ? 'Picked' : 'Compare'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
              {storedOnly.map(sc => {
                const strategy = typeof sc.parameters?.growth_strategy === 'string' ? sc.parameters.growth_strategy as string : null;
                return (
                  <div key={`stored-${sc.scenario_number}`} className="v-card p-4 flex flex-col gap-2.5" data-testid="stored-scenario-card">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="v-tag blue">S{sc.scenario_number}</span>
                      {strategy && <span className="v-tag">{STRATEGY_NAME[strategy] ?? strategy}</span>}
                      <span className="v-tag" title="Built in an earlier session; only its summary is stored">Earlier session</span>
                      {sc.converged === false && <span className="v-tag amber">Not reached</span>}
                    </div>
                    <div className="text-[14.5px] font-semibold text-ink leading-snug">{sc.scenario_label || `Scenario ${sc.scenario_number}`}</div>
                    <div className="grid grid-cols-3 gap-2 pt-1">
                      <div><div className="v-label">Target</div><div className="text-[14px] font-semibold tabular-nums">{sc.target_egr_percentage ?? '—'}</div></div>
                      <div><div className="v-label">Reached</div><div className={`text-[14px] font-semibold tabular-nums ${sc.converged ? 'text-ok' : 'text-warn'}`}>{sc.final_egr_percentage ?? '—'}</div></div>
                      <div><div className="v-label">Steps</div><div className="text-[14px] font-semibold tabular-nums">{sc.iterations ?? '—'}</div></div>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap pt-2.5 border-t border-line2">
                      <button className="v-btn sec sm" onClick={() => ask(`Rebuild scenario ${sc.scenario_number} so I can see its results`)} title="Row-level results are not stored; ask the assistant to rebuild them">
                        <TrendingUp />Rebuild results
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {models.length > 1 && picked.length < 2 && (
              <div className="text-[13px] text-faint">Pick two scenarios to see them row by row.</div>
            )}
            {pairSorted && <CompareTwo a={pairSorted[0]} b={pairSorted[1]} />}

            {models.some(m => m.world_model_tree) && <StrategyDistribution models={models.filter(m => m.world_model_tree)} />}

            {models.length > 1 && (
              <div className="flex flex-col gap-2">
                <div className="v-sec-h pt-2">All scenarios side by side</div>
                <WorldModelCompareView worldModels={models} />
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
