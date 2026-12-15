import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Layers, TrendingUp, GitBranch, BarChart3, GitCompare, ChevronDown, Check, ArrowRight, Sparkles, BarChartHorizontal } from 'lucide-react';
import { Menu } from '../../v4/Menu';
import { usePresence, useSwap } from '../../../lib/motion';
import { ResultsKpis, Breakdown, Waterfall, TreeCanvas, RowInspector, treeRows, strategyName, type ResultRow } from '../../v4/ResultsViews';
import { useStore } from '../../../store/useStore';
import { useRestoreWorldModels } from '../../../lib/useRestoreWorldModels';
import { useSearchParams, useNavigate } from 'react-router-dom';
import WorldModelGraph from '../../chat/WorldModelGraph';
import WorldModelContributionChart from '../../chat/WorldModelContributionChart';
import EstimatesBanner from './EstimatesBanner';
import ForecastStrip from './ForecastStrip';
import { scenarioLabel } from '../../../lib/scenarioRules';
import { useGo } from '../../../lib/links';
import { AskButton } from '../../v4/AskButton';

type ViewMode = 'graph' | 'tree' | 'compare';

const RESULT_VIEWS = ['breakdown', 'waterfall', 'tree', 'drivers', 'reasoning'] as const;

export default function WorldModelPage() {
  const navigate = useNavigate();
  const { worldModels, activeBatchId, stored, syncing } = useStore();
  const [searchParams, setSearchParams] = useSearchParams();
  // Picked scenario by id, so the pick survives new scenarios arriving
  const [pickedId, setPickedId] = useState<string | null>(null);

  // Derive viewMode from URL (?view=compare) so navigation drives it
  const urlView = searchParams.get('view');
  const [localViewMode, setLocalViewMode] = useState<ViewMode>(urlView === 'compare' ? 'compare' : 'tree');
  const viewMode = urlView === 'compare' ? 'compare' : localViewMode;

  const setViewMode = (v: ViewMode) => {
    setLocalViewMode(v);
    if (v === 'compare') {
      setSearchParams(prev => { const p = new URLSearchParams(prev); p.set('view', 'compare'); return p; });
    } else {
      setSearchParams(prev => { const p = new URLSearchParams(prev); p.delete('view'); return p; });
    }
  };

  useRestoreWorldModels();

  // Only show scenarios and forecast belonging to the active batch


  // Sort newest-first for display
  const reversed = useMemo(
    () => worldModels.filter(wm => !activeBatchId || wm.batch_id === activeBatchId).sort((a, b) => b.scenario_number - a.scenario_number),
    [worldModels, activeBatchId],
  );
  // Share of estimated values behind the newest scenario built from a dataset design
  const estimatedShare = reversed[0]?.data_basis?.estimated_share ?? 0;

  const totalCount = reversed.length;

  // ?scenario=<id> (from a Scenarios card) selects that scenario
  const wantScenario = searchParams.get('scenario');
  const pickIdx = (id: string | null) => (id ? reversed.findIndex(w => w.scenario_id === id || String(w.scenario_number) === id) : -1);
  const selectedIdx = Math.max(0, pickIdx(pickedId) >= 0 ? pickIdx(pickedId) : pickIdx(wantScenario));
  const setSelectedIdx = (i: number) => setPickedId(reversed[i]?.scenario_id ?? null);

  const current = reversed[selectedIdx] ?? reversed[0];
  const tree    = current?.world_model_tree ?? null;
  const rows = useMemo(() => (tree ? treeRows(tree) : []), [tree]);
  const [view, setView] = useState<'breakdown' | 'waterfall' | 'tree' | 'drivers' | 'reasoning'>('breakdown');
  // The open row belongs to one scenario; switching scenario closes it
  const [opened, setOpened] = useState<{ sid?: string; row: ResultRow } | null>(null);
  const openRow = opened && opened.sid === current?.scenario_id ? opened.row : null;
  const setOpenRow = (row: ResultRow | null) => setOpened(row ? { sid: current?.scenario_id, row } : null);
  const inspector = usePresence(openRow, 200);
  // A new results view or a different scenario visibly arrives
  const viewRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  useSwap(viewRef, view, RESULT_VIEWS);
  useSwap(pageRef, current?.scenario_id);

  // Older links asked for ?view=compare here; comparing now lives in Scenarios
  useEffect(() => {
    if (urlView === 'compare') navigate(`/dashboard/scenarios${activeBatchId ? `?batch=${activeBatchId}` : ''}`, { replace: true });
  }, [urlView, activeBatchId, navigate]);
  void setViewMode; void viewMode;

  // ?row=<name> (from the table, Structure or the optimiser) opens that row
  const wantRow = searchParams.get('row');
  useEffect(() => {
    if (!wantRow || rows.length === 0) return;
    const row = rows.find(r => r.label === wantRow);
    const sid = current?.scenario_id;
    if (row) requestAnimationFrame(() => setOpened({ sid, row }));
    setSearchParams(p => { const n = new URLSearchParams(p); n.delete('row'); return n; }, { replace: true });
  }, [wantRow, rows, current?.scenario_id, setSearchParams]);

  const go = useGo();
  const storedHere = stored?.batchId === activeBatchId ? stored.optimization : [];
  const storedCount = new Set([...storedHere.map(x => x.scenario_number), ...reversed.map(w => w.scenario_number)]).size;
  // Still reading the server: say so instead of "nothing here"
  const waiting = totalCount === 0 && syncing;

  return (
    <div className="flex h-full min-h-0" data-testid="results-view">
      <div ref={pageRef} className="v-end flex-1 min-w-0 overflow-y-auto custom-scrollbar px-5 pt-4 pb-10 flex flex-col gap-4" style={{ containerType: 'inline-size' }}>
        {/* header */}
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="min-w-0">
            <h2 className="v-h">Results</h2>
            <div className="v-sec-s mt-0.5">
              {current
                ? <>{scenarioLabel(current)} · {strategyName(current.growth_strategy)} strategy</>
                : 'Where the change comes from, row by row'}
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {totalCount > 1 && (
              <Menu
                align="right"
                width={280}
                trigger={({ toggle }) => (
                  <button className="v-btn sec sm" onClick={toggle} data-testid="scenario-picker">
                    S{current?.scenario_number} · {current?.egr_target_percentage}<ChevronDown />
                  </button>
                )}
              >
                {(close) => (
                  <div>
                    <div className="v-mh">Show scenario</div>
                    {reversed.map((wm, i) => (
                      <button key={wm.scenario_id} className={`v-mi ${i === selectedIdx ? 'on' : ''}`} onClick={() => { setSelectedIdx(i); close(); }}>
                        <span className="min-w-0">
                          <span className="block font-medium truncate">{scenarioLabel(wm)}</span>
                          <span className="ms">{strategyName(wm.growth_strategy)} · target {wm.egr_target_percentage} · {wm.status === 'converged' ? 'reached' : 'not reached'}</span>
                        </span>
                        {i === selectedIdx && <Check className="ck" />}
                      </button>
                    ))}
                  </div>
                )}
              </Menu>
            )}
            {storedCount > 1 && (
              <button className="v-btn sec sm" onClick={() => go('scenarios')} data-testid="results-scenarios"><GitCompare />{storedCount} scenarios</button>
            )}
            <button className="v-btn primary sm" onClick={() => go('table')} title="Ask for another scenario in the conversation">
              <TrendingUp />New scenario
            </button>
          </div>
        </div>

        {estimatedShare > 0 && <EstimatesBanner share={estimatedShare} />}

        <ForecastStrip />

        {waiting ? (
          <div className="v-stg flex-1 flex items-center justify-center py-20" style={{ animationDelay: '150ms' }} role="status" aria-label="Loading results"><span className="v-spin" style={{ width: 24, height: 24, borderWidth: 3 }} /></div>
        ) : totalCount === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center py-20 gap-2" data-testid="results-empty">
            <div className="w-12 h-12 rounded-xl bg-tint text-btn grid place-items-center mb-1"><Layers className="h-6 w-6" /></div>
            {storedCount > 0 ? (
              <>
                <div className="text-[17px] font-semibold text-ink">These results need a refresh</div>
                <p className="text-[13.5px] text-ink-muted max-w-sm">The table changed after the last scenario was solved, so its row by row figures no longer apply. Run the goal again to see them.</p>
                <div className="flex gap-2 mt-2">
                  <AskButton className="v-btn primary" icon={<TrendingUp />} message={`Run scenario ${Math.max(...storedHere.map(x => x.scenario_number))} again on the current table`}>Run it again</AskButton>
                  <button className="v-btn sec" onClick={() => go('scenarios')}>See the scenarios</button>
                </div>
              </>
            ) : (
              <>
                <div className="text-[17px] font-semibold text-ink">No results yet</div>
                <p className="text-[13.5px] text-ink-muted max-w-sm">Set a goal for your table in the conversation. Results show where each part of the change comes from.</p>
                <button className="v-btn primary mt-2" onClick={() => go('table')}>Go to the table<ArrowRight /></button>
              </>
            )}
          </div>
        ) : !tree ? (
          <div className="flex flex-col gap-3">
            <div className="v-card px-4 py-3 text-[13px] text-ink-muted">This scenario has no row-level breakdown. Showing how the optimiser reached it instead.</div>
            <div className="v-card p-4"><WorldModelGraph worldModel={current} /></div>
          </div>
        ) : (
          <>
            <ResultsKpis wm={current} />
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="v-seg" role="group" aria-label="Results view">
                {([
                  ['breakdown', 'Breakdown', BarChart3],
                  ['waterfall', 'Waterfall', BarChartHorizontal],
                  ['tree', 'Tree', GitBranch],
                  ['drivers', 'Drivers', TrendingUp],
                  ['reasoning', 'How it was solved', Sparkles],
                ] as const).map(([id, label, Icon]) => (
                  <button key={id} aria-pressed={view === id} onClick={() => setView(id)} data-testid={`rv-${id}`}><Icon />{label}</button>
                ))}
              </div>
              <span className="text-[12px] text-faint">{rows.length} rows · click any row for details</span>
            </div>

            <div ref={viewRef} className="flex flex-col gap-4">
            {view === 'breakdown' && <Breakdown rows={rows} onOpen={setOpenRow} selectedId={openRow?.id} />}
            {view === 'waterfall' && <Waterfall tree={tree} rows={rows} onOpen={setOpenRow} />}
            {view === 'tree' && <TreeCanvas tree={tree} layoutKey={`tree:${current.scenario_id}`} rows={rows} onOpen={setOpenRow} selectedId={openRow?.id} />}
            {view === 'drivers' && <WorldModelContributionChart tree={tree} />}
            {view === 'reasoning' && <div className="v-card p-4"><WorldModelGraph worldModel={current} /></div>}
            </div>
          </>
        )}
      </div>

      {inspector.shown && <RowInspector row={inspector.shown} closing={inspector.closing} onClose={() => setOpenRow(null)} />}
    </div>
  );
}
