import React, { useMemo, useState } from 'react';
import { ArrowRight, BarChart3, Gauge, Layers, Lock, SlidersHorizontal, Target } from 'lucide-react';
import { useStore } from '../../../store/useStore';
import { usePresence } from '../../../lib/motion';
import { scenarioLabel } from '../../../lib/scenarioRules';
import { useGo } from '../../../lib/links';
import { AskMenu } from '../../v4/AskButton';
import ForecastStrip from './ForecastStrip';
import { tableModel } from '../../../lib/tableModel';
import { useRestoreWorldModels } from '../../../lib/useRestoreWorldModels';
import { useWorkspaceProgress } from '../useWorkspaceProgress';
import DraggableCanvas, { type CanvasEdge, type CanvasNode } from '../../v4/DraggableCanvas';
import { RowInspector, treeRows, type ResultRow } from '../../v4/ResultsViews';
import { fmtNum, fmtPct, pctNum, STRATEGY_DESC, STRATEGY_NAME } from '../../v4/format';

type ONode = CanvasNode & { kind: 'row' | 'solver' | 'goal'; title: string; note: string; tone?: string; result?: ResultRow; fixed?: boolean };
const W = 230, H = 60, GAP = 14;
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Optimiser: which rows move, what is locked, how it was solved and the goal they add up to. */
export default function OptimisePanel() {
  const go = useGo();
  const { worldModels, activeBatchId, pipelineStage, egrTarget, datasetDesign, records, syncing, optimisationResult } = useStore();
  useRestoreWorldModels();
  const { scenarioCount } = useWorkspaceProgress();
  const wm = useMemo(() => worldModels.filter(w => w.batch_id === activeBatchId).sort((a, b) => b.scenario_number - a.scenario_number)[0] ?? null, [worldModels, activeBatchId]);
  const tree = wm?.world_model_tree ?? null;
  const rows = useMemo(() => (tree ? treeRows(tree) : []), [tree]);
  const table = useMemo(() => tableModel(datasetDesign, records?.batchId === activeBatchId ? records.rows : []), [datasetDesign, records, activeBatchId]);

  const [opened, setOpened] = useState<{ sid: string; id: string } | null>(null);
  const openRow = (opened && opened.sid === wm?.scenario_id && rows.find(r => r.id === opened.id)) || null;
  const inspector = usePresence(openRow, 200, (a, b) => a?.id === b?.id);

  const { nodes, edges } = useMemo(() => {
    const ns: ONode[] = [], es: CanvasEdge[] = [];
    const max = Math.max(1, ...rows.map(r => Math.abs(r.delta)));
    const list: Omit<ONode, 'x' | 'y' | 'w' | 'h'>[] = rows.length
      ? [...rows].sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)).map(r => ({
        id: r.id, kind: 'row', label: `${r.label}, ${r.fixed ? 'locked' : fmtPct(r.changePct)}`, title: r.label, result: r, fixed: r.fixed,
        note: r.fixed ? `${fmtNum(r.original)} · locked` : `${fmtNum(r.original)} → ${fmtNum(r.final)} · ${fmtPct(r.changePct)}`,
      }))
      : (table?.rows ?? []).filter(r => !r.derived && r.optimised).map(r => ({ id: r.id, kind: 'row', label: r.name, title: r.name, note: r.unit || 'Can change' }));
    if (list.length === 0) return { nodes: ns, edges: es };
    list.forEach((n, i) => ns.push({ ...n, x: 0, y: i * (H + GAP), w: W, h: H }));
    const mid = (list.length * (H + GAP) - GAP - H) / 2;
    ns.push({
      id: 'solver', kind: 'solver', x: 340, y: mid, w: W, h: H, label: 'Solver',
      title: wm ? `${STRATEGY_NAME[wm.growth_strategy] ?? wm.growth_strategy} strategy` : 'Optimiser',
      note: wm ? `Newton-Raphson · ${wm.optimization_result.iterations} steps` : 'Waits for a goal',
    });
    ns.push({
      id: 'goal', kind: 'goal', x: 680, y: mid, w: W, h: H, label: 'Goal',
      title: wm ? `${wm.optimization_result.final_egr_percentage} reached` : 'No goal yet',
      note: wm && tree ? `Target ${wm.egr_target_percentage} · total ${fmtNum(tree.final_total)}` : 'Set one in the conversation',
      tone: wm ? (wm.status === 'converged' ? '#1B7A4B' : '#B25E00') : undefined,
    });
    list.forEach(n => es.push({ from: n.id, to: 'solver', width: n.result ? (n.fixed ? 1.2 : 1.4 + (Math.abs(n.result.delta) / max) * 6) : 1.6, color: n.fixed ? '#B9C4D8' : n.result && n.result.delta < 0 ? '#EDB48F' : '#9DBCE6', dashed: n.fixed }));
    es.push({ from: 'solver', to: 'goal', width: 5, color: '#1076E1' });
    return { nodes: ns, edges: es };
  }, [rows, table, wm, tree]);

  if (pipelineStage === 'ips') {
    return (
      <div className="flex-1 flex flex-col items-center justify-center text-center py-20 gap-2" role="status" data-testid="optimiser-running">
        <span className="v-spin mb-2" style={{ width: 28, height: 28, borderWidth: 3 }} />
        <div className="text-[17px] font-semibold text-ink">Solving for {fmtPct(egrTarget)}</div>
        <p className="text-[13.5px] text-ink-muted max-w-sm">Finding the values that reach your goal while locked rows stay as they are.</p>
      </div>
    );
  }

  if (nodes.length === 0) {
    return syncing ? (
      <div className="v-stg flex-1 flex items-center justify-center py-20" style={{ animationDelay: '150ms' }} role="status" aria-label="Loading optimiser"><span className="v-spin" style={{ width: 24, height: 24, borderWidth: 3 }} /></div>
    ) : (
      <div className="flex-1 flex flex-col items-center justify-center text-center py-20 gap-2" data-testid="optimiser-empty">
        <div className="w-12 h-12 rounded-xl bg-tint text-btn grid place-items-center mb-1"><Gauge className="h-6 w-6" /></div>
        <div className="text-[17px] font-semibold text-ink">Nothing to optimise yet</div>
        <p className="text-[13.5px] text-ink-muted max-w-sm">Build a table and set a growth goal. This view then shows which rows move and which stay locked.</p>
        <button className="v-btn primary mt-2" onClick={() => go('table')}>Go to the table<ArrowRight /></button>
      </div>
    );
  }

  const locked = rows.filter(r => r.fixed);
  const partly = rows.filter(r => !r.fixed && r.points.some(p => p.status === 'fixed'));
  const context = (table?.rows ?? []).filter(r => !r.derived && !r.optimised);
  const p = wm?.optimization_params;
  const facts: [string, string, string?][] = wm ? [
    ['Goal', wm.egr_target_percentage, `Reached ${wm.optimization_result.final_egr_percentage}`],
    ['Strategy', STRATEGY_NAME[wm.growth_strategy] ?? wm.growth_strategy, STRATEGY_DESC[wm.growth_strategy]],
    ['Steps', String(wm.optimization_result.iterations), wm.optimization_result.convergence_error != null ? `Within ${(wm.optimization_result.convergence_error * 100).toFixed(3)}% of the goal` : undefined],
    ['Step size', String(p?.learning_rate ?? '—'), p?.scale_factor && p.scale_factor !== 1 ? `Strategy weight ${p.scale_factor}` : undefined],
  ] : [];

  return (
    <div className="flex h-full min-h-0" data-testid="optimiser-view">
      <div className="v-end flex-1 min-w-0 overflow-y-auto custom-scrollbar px-5 pt-4 pb-10 flex flex-col gap-4 [&>*]:shrink-0" style={{ containerType: 'inline-size' }}>
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="min-w-0">
            <h2 className="v-h">Optimiser</h2>
            <div className="v-sec-s mt-0.5">{wm ? `S${wm.scenario_number} · ${scenarioLabel(wm)}` : 'The rows a goal would move'}</div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {scenarioCount > 1 && <button className="v-btn ghost sm" onClick={() => go('scenarios')}><Layers />{scenarioCount} scenarios</button>}
            {wm && <button className="v-btn sec sm" onClick={() => go('results', { scenario: wm.scenario_id })} data-testid="optimiser-results"><BarChart3 />Results</button>}
            <AskMenu
              className="v-btn primary sm"
              icon={<Target />}
              heading="Grow the total by"
              options={[5, 8, 10, 12, 15, 20].map(n => ({ label: `${n}%`, note: wm && Math.abs(pctNum(wm.egr_target_percentage) - n) < 0.05 ? 'The goal now' : undefined, message: `${wm ? 'Set a new goal: grow' : 'Grow'} the total by ${n}%` }))}
              testId="optimiser-goal"
            >{wm ? 'Change the goal' : 'Set a goal'}</AskMenu>
          </div>
        </div>

        {!wm && scenarioCount > 0 && !syncing && (
          <div className="v-card px-4 py-3 text-[13px] text-ink-muted">The table changed after the last scenario was solved{optimisationResult ? ` (it reached ${fmtPct(optimisationResult.egrAchieved, 2)})` : ''}. Run the goal again to see how the current rows move.</div>
        )}

        <DraggableCanvas<ONode>
          layoutKey={`optimiser:${wm?.scenario_id ?? activeBatchId}`}
          nodes={nodes}
          edges={edges}
          selectedId={openRow?.id}
          height={420}
          label="How the rows reach the goal"
          onOpen={n => {
            if (n.result && wm) setOpened({ sid: wm.scenario_id, id: n.id });
            else if (n.kind === 'row') go('table', { row: n.title });
            else return 'stay';
          }}
          renderNode={(n, { selected }) => (
            <>
              <rect className="box" width={n.w} height={n.h} rx={9} fill={n.kind === 'solver' ? '#EAF2FE' : '#fff'} stroke={selected ? '#1076E1' : n.kind === 'goal' && n.tone ? n.tone : '#C5D0E3'} strokeWidth={selected ? 2 : n.kind === 'goal' ? 1.5 : 1} strokeDasharray={n.fixed ? '5 4' : undefined} />
              <text x={12} y={25} fontSize="12.5" fontWeight={700} fill={n.tone ?? '#0D1640'}>{clip(n.title, 29)}</text>
              <text x={12} y={44} fontSize="11.5" fill="#4A5677">{clip(n.note, 36)}</text>
            </>
          )}
        />

        {facts.length > 0 && (
          <div className="v-kpis" data-testid="optimiser-facts">
            {facts.map(([k, v, s], i) => (
              <div key={k} className="v-kpi" style={{ animationDelay: `${i * 60}ms` }}><div className="k">{k}</div><div className="v">{v}</div>{s && <div className="s">{s}</div>}</div>
            ))}
          </div>
        )}

        {(locked.length > 0 || partly.length > 0 || context.length > 0) && (
          <div className="v-card p-4 flex flex-col gap-3" data-testid="optimiser-locks">
            {locked.length > 0 && (
              <Chips title="Locked rows" note="Kept exactly as they were" icon={<Lock />} items={locked.map(r => r.label)} onPick={name => go('table', { row: name })} />
            )}
            {partly.length > 0 && <Chips title="Partly locked" note="Some periods were kept" icon={<Lock />} items={partly.map(r => r.label)} onPick={name => go('table', { row: name })} />}
            {context.length > 0 && <Chips title="Context only" note="In the table, but left out of the goal" items={context.map(r => r.name)} onPick={name => go('table', { row: name })} />}
          </div>
        )}

        {wm?.ds_decision?.reasoning && (
          <div className="v-card p-4">
            <div className="v-sec-h flex items-center gap-1.5"><SlidersHorizontal className="h-4 w-4 text-navy" />Why this strategy</div>
            <p className="text-[13.5px] text-ink leading-relaxed mt-1 max-w-[80ch]">{wm.ds_decision.reasoning}</p>
          </div>
        )}

        <ForecastStrip />
      </div>
      {inspector.shown && <RowInspector row={inspector.shown} closing={inspector.closing} onClose={() => setOpened(null)} />}
    </div>
  );
}

function Chips({ title, note, icon, items, onPick }: { title: string; note: string; icon?: React.ReactNode; items: string[]; onPick: (name: string) => void }) {
  return (
    <div>
      <div className="text-[13px] font-semibold text-ink">{title} <span className="font-normal text-faint">· {note}</span></div>
      <div className="flex gap-1.5 flex-wrap mt-1.5">{items.map(n => <button key={n} className="v-chip" onClick={() => onPick(n)} title="Show in the table">{icon}{n}</button>)}</div>
    </div>
  );
}
