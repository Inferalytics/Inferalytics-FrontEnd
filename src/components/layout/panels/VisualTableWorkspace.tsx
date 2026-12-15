import React, { useState, useMemo, useRef } from 'react';
import { Sparkles, Download, Layers, ArrowRight, Table2, Network, LayoutGrid, Scale } from 'lucide-react';
import { useStore } from '../../../store/useStore';
import { useCellFlash, usePresence, useSwap } from '../../../lib/motion';
import { Breakdown, ResultsKpis, TreeCanvas, RowInspector, treeRows, type ResultRow } from '../../v4/ResultsViews';
import { useAllScenarios } from '../../../lib/scenarios';
import { scenarioLabel } from '../../../lib/scenarioRules';
import { pickFile, useGo } from '../../../lib/links';
import WorldModelCompareView from '../../chat/WorldModelCompareView';
import CombinedSpreadsheetTable from './CombinedSpreadsheetTable';
import ConfigureBar from './ConfigureBar';
import DatasetDesignTable from './DatasetDesignTable';
import EstimatesBanner from './EstimatesBanner';
import { useWorkspaceProgress } from '../useWorkspaceProgress';
import { exportWorkspaceTableToCsv } from '../../../lib/workspaceTableUtils';
import { designToCsv } from '../../../lib/datasetDesign';

interface VisualTableWorkspaceProps {
  onWhatIfPrompt?: (prompt: string) => void;
  triggerToast?: (msg: string) => void;
}

const TABLE_MODES = ['grid', 'world_model', 'compare'] as const;
const WM_SUBVIEWS = ['matrix', 'tree'] as const;

function EmptyModel({ title, text, action }: { title: string; text: string; action: { label: string; fn: () => void } }) {
  return (
    <div className="flex-1 flex flex-col items-center justify-center text-center py-16 gap-2" data-testid="model-empty">
      <div className="w-12 h-12 rounded-xl bg-tint text-btn grid place-items-center mb-1"><Layers className="h-6 w-6" /></div>
      <div className="text-[17px] font-semibold text-ink">{title}</div>
      <p className="text-[13.5px] text-ink-muted max-w-sm">{text}</p>
      <button className="v-btn primary sm mt-2" onClick={action.fn}>{action.label}<ArrowRight /></button>
    </div>
  );
}

export default function VisualTableWorkspace({ onWhatIfPrompt, triggerToast }: VisualTableWorkspaceProps) {
  const go = useGo();
  const {
    visualTable,
    updateTableCell,
    activeBatchId,
    datasetDesign,
    worldModels,
    workspaceTable,
    tableWorkspaceViewMode,
    setTableWorkspaceViewMode,
    worldModelLoading,
    isAwaitingDataSelection,
    worldModelSubView,
    setWorldModelSubView,
    configureStep,
    toggleConfigureLock,
  } = useStore();

  const { scenarioCount } = useWorkspaceProgress();

  // Configure step: which spreadsheet rows can be / are locked
  const lockableLabels = useMemo(
    () => (configureStep ? new Set(configureStep.items.map(i => i.label)) : undefined),
    [configureStep],
  );
  const lockedLabels = useMemo(
    () => (configureStep ? new Set(configureStep.locked) : undefined),
    [configureStep],
  );

  const [editingCell, setEditingCell] = useState<{ rowId: string; year: string } | null>(null);
  const [editValue, setEditValue] = useState<string>('');

  // Derive batch-specific world models
  const batchModels = useMemo(() => {
    return activeBatchId
      ? worldModels.filter(w => !w.batch_id || w.batch_id === activeBatchId)
      : worldModels;
  }, [worldModels, activeBatchId]);

  const { all: compared } = useAllScenarios();

  // Which what-if chip the user last asked for (highlight only)
  const [selectedWhatIf, setSelectedWhatIf] = useState<number | null>(null);

  // newest model of this workspace (its id keys the saved tree layout)
  const latestBatchModel = useMemo(
    () => [...worldModels].filter(w => !activeBatchId || w.batch_id === activeBatchId).sort((a, b) => b.scenario_number - a.scenario_number)[0],
    [worldModels, activeBatchId],
  );
  const [openTreeRow, setOpenTreeRow] = useState<ResultRow | null>(null);
  const treeInspector = usePresence(openTreeRow, 200);
  // Switching Table / World model / Compare (and Drivers / Tree) animates the new content in
  const contentRef = useRef<HTMLDivElement>(null);
  // Only a solved scenario has a world model; before that there is nothing to break down
  const modelTree = latestBatchModel?.world_model_tree ?? null;
  const modelRows = useMemo(() => (modelTree ? treeRows(modelTree) : []), [modelTree]);

  // ─────────────────────────────────────────────────────────────────────────────
  // CSV Export Handlers
  // ─────────────────────────────────────────────────────────────────────────────
  const hasValidWorkspaceTable = Boolean(
    workspaceTable &&
    workspaceTable.columns &&
    workspaceTable.columns.length > 0 &&
    workspaceTable.rows &&
    workspaceTable.rows.length > 0
  );

  // A batch with a dataset design uses it as its spreadsheet at every step: the real file / web
  // values are merged into it, and its rows are what the Configure step locks.
  const showDesign = Boolean(datasetDesign && tableWorkspaceViewMode === 'grid');

  // Share of estimated values behind the latest world model built from a dataset design
  const latestWorldModel = batchModels[batchModels.length - 1];
  const estimatedShare = latestWorldModel?.data_basis?.estimated_share ?? 0;

  const handleExportCSV = () => {
    if (showDesign && datasetDesign) {
      const csvContent = 'data:text/csv;charset=utf-8,' + encodeURIComponent(designToCsv(datasetDesign));
      const link = document.createElement('a');
      link.setAttribute('href', csvContent);
      link.setAttribute('download', `inferalytics_dataset_design_${new Date().toISOString().slice(0, 10)}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      if (triggerToast) triggerToast('Exported the dataset design to CSV');
      return;
    }

    if (hasValidWorkspaceTable && workspaceTable) {
      const csvContent = 'data:text/csv;charset=utf-8,' + encodeURIComponent(exportWorkspaceTableToCsv(workspaceTable));
      const link = document.createElement('a');
      link.setAttribute('href', csvContent);
      link.setAttribute('download', `inferalytics_combined_workspace_${new Date().toISOString().slice(0, 10)}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      if (triggerToast) triggerToast('Exported combined workspace to CSV');
      return;
    }

    const allYears = [...visualTable.years.historical, ...visualTable.years.projected];
    const headers = ['Metric', 'Category', ...allYears].join(',');
    const rowsCsv = visualTable.rows.map(r => {
      const vals = allYears.map(yr => r.values[yr] ?? '');
      return `"${r.name}","${r.section}",${vals.join(',')}`;
    });
    const csvContent = 'data:text/csv;charset=utf-8,' + encodeURIComponent([headers, ...rowsCsv].join('\n'));
    const link = document.createElement('a');
    link.setAttribute('href', csvContent);
    link.setAttribute('download', `inferalytics_visual_workspace_${new Date().toISOString().slice(0,10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    if (triggerToast) triggerToast('Exported visual data workspace to CSV');
  };

  const handleWhatIfClick = (deltaPct: number, label: string) => {
    setSelectedWhatIf(deltaPct);
    if (onWhatIfPrompt) {
      onWhatIfPrompt(deltaPct === 0 ? "Reset table to baseline model" : `What if we model a ${deltaPct > 0 ? '+' : ''}${deltaPct}% growth shift across projected years?`);
    }
    if (triggerToast) triggerToast(`Asked the advisor to model: ${label}`);
  };

  // ─────────────────────────────────────────────────────────────────────────────
  // Structured Visual Table Model (Derived from Real Active World Model or Visual Table)
  // ─────────────────────────────────────────────────────────────────────────────
  const allYears = useMemo(() => {
    const h = visualTable?.years?.historical || [];
    const p = visualTable?.years?.projected || [];
    if (h.length > 0 || p.length > 0) return [...h, ...p];
    if (visualTable?.rows && visualTable.rows.length > 0) {
      return Object.keys(visualTable.rows[0].values);
    }
    return [];
  }, [visualTable]);

  const activeTableRows = useMemo(() => visualTable?.rows ?? [], [visualTable]);

  const sections = Array.from(new Set(activeTableRows.map(r => r.section)));

  const handleCellEditSubmit = (rowId: string, year: string) => {
    const num = parseFloat(editValue.replace(/[^0-9.-]/g, ''));
    if (!isNaN(num)) {
      updateTableCell(rowId, year, num);
      if (triggerToast) triggerToast(`Updated cell to ${num.toLocaleString()}`);
    }
    setEditingCell(null);
  };

  const formatNumber = (val: number | undefined, isCurrency: boolean, isFirstRowInSection: boolean) => {
    if (val === undefined || isNaN(val)) return '—';
    const formatted = val.toLocaleString('en-US', {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1
    });
    if (isCurrency && isFirstRowInSection) {
      return `$${formatted}`;
    }
    return formatted;
  };

  const workspaceTitle = hasValidWorkspaceTable
    ? 'Your data'
    : activeTableRows.length > 0 ? visualTable.activeScenarioName || 'Your table' : 'Your table';

  // Calculate column totals for all rows
  const hasCurrencyRow = activeTableRows.some(r => r.isCurrency);
  const columnTotals = useMemo(() => {
    const totals: Record<string, number> = {};
    if (activeTableRows.length === 0) return totals;

    allYears.forEach(yr => {
      let sum = 0;
      activeTableRows.forEach(r => {
        sum += (r.values[yr] || 0);
      });
      totals[yr] = sum;
    });
    return totals;
  }, [activeTableRows, allYears]);

  // Cells (and totals) whose value just changed flash once
  const flatCells = useMemo(() => {
    const out: Record<string, number> = {};
    activeTableRows.forEach(r => allYears.forEach(yr => { if (r.values[yr] !== undefined) out[`${r.id}|${yr}`] = r.values[yr]; }));
    allYears.forEach(yr => { if (columnTotals[yr] !== undefined) out[`total|${yr}`] = columnTotals[yr]; });
    return out;
  }, [activeTableRows, allYears, columnTotals]);
  const flash = useCellFlash(flatCells, activeBatchId);

  const viewTitle = tableWorkspaceViewMode === 'compare'
    ? 'Compare scenarios'
    : tableWorkspaceViewMode === 'world_model'
    ? 'World model'
    : showDesign
    ? 'Your table'
    : workspaceTitle;
  const viewMeta = tableWorkspaceViewMode === 'compare'
    ? `${compared.length} ${compared.length === 1 ? 'scenario' : 'scenarios'}`
    : tableWorkspaceViewMode === 'world_model'
    ? (latestBatchModel ? `S${latestBatchModel.scenario_number} · ${scenarioLabel(latestBatchModel)}` : '')
    : showDesign && datasetDesign
    ? `${datasetDesign.granularity === 'yearly' ? 'Yearly' : 'Quarterly'} · built with the advisor`
    : activeTableRows.length > 0 ? visualTable.activeScenarioName || '' : '';

  useSwap(contentRef, tableWorkspaceViewMode, TABLE_MODES);
  useSwap(contentRef, worldModelSubView, WM_SUBVIEWS);

  return (
    <div className="w-full h-full min-h-0 bg-white overflow-hidden flex flex-col animate-fade-in" data-testid="table-view">

      {/* ── Header ── */}
      <div className="shrink-0 px-5 pt-4 pb-3 border-b border-line2 bg-white flex flex-col gap-3">
        <div className="flex items-start justify-between gap-3 min-w-0 flex-wrap">
          <div className="min-w-0">
            <h2 className="v-h truncate">{viewTitle}</h2>
            {viewMeta && <div className="v-sec-s truncate mt-0.5">{viewMeta}</div>}
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <div className="v-seg" role="group" aria-label="View">
              <button aria-pressed={tableWorkspaceViewMode === 'grid'} onClick={() => setTableWorkspaceViewMode('grid')} data-testid="mode-grid">
                <Table2 />Table
              </button>
              <button
                aria-pressed={tableWorkspaceViewMode === 'world_model'}
                onClick={() => !isAwaitingDataSelection && setTableWorkspaceViewMode('world_model')}
                disabled={isAwaitingDataSelection}
                title={isAwaitingDataSelection ? 'Answer the data source question first' : 'Drivers behind the result'}
                className={isAwaitingDataSelection ? 'opacity-40 cursor-not-allowed' : ''}
                data-testid="mode-world"
              >
                <Layers />World model
              </button>
              <button aria-pressed={tableWorkspaceViewMode === 'compare'} onClick={() => setTableWorkspaceViewMode('compare')} data-testid="mode-compare">
                <Scale />Compare
                {compared.length > 0 && <span className="v-tag blue" style={{ padding: '0 5px' }}>{compared.length}</span>}
              </button>
            </div>
            <button className="v-btn sec sm" onClick={handleExportCSV} title="Download CSV" data-testid="export-csv">
              <Download />Export
            </button>
            {!configureStep && hasValidWorkspaceTable && (
              <button
                className="v-btn primary sm"
                onClick={() => go(scenarioCount > 0 ? 'scenarios' : 'structure')}
              >
                {scenarioCount > 0 ? 'Scenarios' : 'Structure'}<ArrowRight />
              </button>
            )}
          </div>
        </div>

        {tableWorkspaceViewMode !== 'grid' && estimatedShare > 0 && (
          <EstimatesBanner share={estimatedShare} />
        )}

        {!configureStep && !showDesign && batchModels.length > 0 && (
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[12px] text-faint mr-1">Try a scenario</span>
            {[
              { delta: -10, label: '−10%' },
              { delta: -5,  label: '−5%' },
              { delta: 0,   label: 'Base' },
              { delta: 5,   label: '+5%' },
              { delta: 10,  label: '+10%' },
              { delta: 15,  label: '+15%' },
            ].map((sc) => {
              const isSelected = (selectedWhatIf ?? 0) === sc.delta;
              return (
                <button
                  key={sc.delta}
                  onClick={() => handleWhatIfClick(sc.delta, sc.delta === 0 ? 'Baseline Model' : `${sc.label} Scenario`)}
                  className={`v-chip ${isSelected ? '!border-btn !text-btn !bg-tint' : ''}`}
                  style={{ height: 26, fontSize: 12, padding: '0 9px' }}
                >
                  {sc.label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* ── Content View ── */}
      <div ref={contentRef} className="flex-1 min-h-0 flex flex-col">
      {showDesign && datasetDesign ? (
        <>
          <ConfigureBar />
          <DatasetDesignTable
            design={datasetDesign}
            batchId={activeBatchId}
            triggerToast={triggerToast}
            lockableLabels={lockableLabels}
            lockedLabels={lockedLabels}
            onToggleLock={toggleConfigureLock}
            lockDisabled={configureStep?.submitting}
          />
        </>
      ) : !hasValidWorkspaceTable && activeTableRows.length === 0 && tableWorkspaceViewMode === 'grid' ? (
        <div className="flex-1 min-h-[460px] flex flex-col items-center justify-center p-8 sm:p-16 text-center bg-[#F8FAFD]/40">
          <div className="h-16 w-16 rounded-[12px] bg-[#EAF2FE] border border-[#C9DCF7] flex items-center justify-center mb-4 shadow-xs">
            <Table2 className="h-8 w-8 text-[#0E6BD8]" />
          </div>
          <h3 className="text-[17px] font-semibold text-ink mb-1">No table yet</h3>
          <p className="text-[13.5px] text-ink-muted max-w-md mb-5 leading-relaxed">
            Describe what you want to plan in the conversation, or start from a file. Your table builds here.
          </p>
          <div className="flex items-center gap-3">
            <button
              onClick={pickFile}
              data-testid="empty-upload"
              className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0E6BD8] hover:opacity-90 text-white text-xs font-bold shadow-xs transition-all cursor-pointer"
            >
              <Sparkles className="h-4 w-4" />
              <span>Start from a file</span>
            </button>
          </div>
        </div>
      ) : tableWorkspaceViewMode === 'compare' ? (
        <div className="v-end flex-1 min-h-0 overflow-auto custom-scrollbar w-full p-4 sm:p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2 flex-wrap shrink-0">
            <div className="v-sec-s">How the scenarios of this workspace differ in target, strategy and steps</div>
            <div className="flex gap-2 flex-wrap">
              <button className="v-btn ghost sm" onClick={() => go('forecast')}>Compare forecasts<ArrowRight /></button>
              <button className="v-btn ghost sm" onClick={() => go('scenarios')} data-testid="open-scenarios">Open scenarios<ArrowRight /></button>
            </div>
          </div>

          {compared.length === 0 && (
            <EmptyModel
              title="Nothing to compare yet"
              text="Set a goal for your table. Each goal or strategy you try becomes a scenario here."
              action={{ label: 'Go to the table', fn: () => setTableWorkspaceViewMode('grid') }}
            />
          )}

          {compared.length > 0 && <WorldModelCompareView worldModels={compared} />}

          {workspaceTable && workspaceTable.columns?.some(c => c.id.startsWith('scenario') || c.id.startsWith('forecast')) && (
            <div className="bg-white rounded-[12px] border border-warm-border shadow-card overflow-hidden shrink-0">
              <div className="px-4 py-3 border-b border-warm-border/60">
                <span className="text-[12.5px] font-bold text-warm-text">Full Scenario &amp; Forecast Matrix</span>
              </div>
              <div className="overflow-x-auto custom-scrollbar">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-warm-border/50 bg-warm-bg/40">
                      {workspaceTable.columns.map(col => (
                        <th key={col.id} className="px-4 py-2 text-[11.5px] font-semibold text-warm-muted   whitespace-nowrap">
                          {col.name}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {workspaceTable.rows.map(row => (
                      <tr key={row.id} className="border-b border-warm-border/30">
                        {workspaceTable.columns.map(col => {
                          const val = row[col.id];
                          const display = val === undefined || val === null
                            ? '—'
                            : typeof val === 'number'
                              ? val.toLocaleString(undefined, { maximumFractionDigits: 4 })
                              : String(val);
                          return (
                            <td key={col.id} className="px-4 py-2 text-[11.5px] tabular-nums text-warm-text whitespace-nowrap">
                              {display}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      ) : tableWorkspaceViewMode === 'world_model' ? (
        <div className="v-end flex-1 min-h-0 overflow-auto custom-scrollbar w-full p-4 flex flex-col gap-4">

          {worldModelLoading ? (
            /* ── Loading Skeleton — shown while backend builds the World Model ── */
            <div className="flex flex-col gap-4 animate-pulse">
              {/* Sub-view switcher placeholder */}
              <div className="flex items-center justify-between gap-2 flex-wrap shrink-0">
                <div className="flex items-center gap-1 bg-[#F1F4FA] p-1 rounded-xl border border-warm-border/60">
                  <div className="h-7 w-36 rounded-lg bg-[#DCE3F0]" />
                  <div className="h-7 w-32 rounded-lg bg-[#DCE3F0] ml-1" />
                </div>
                <div className="h-5 w-32 rounded bg-[#DCE3F0]" />
              </div>

              {/* Processing banner */}
              <div className="flex items-center gap-3 rounded-xl border border-[#C9DCF7] bg-[#EAF2FE] px-4 py-3">
                <div className="h-9 w-9 rounded-xl bg-[#C9DCF7] shrink-0" />
                <div className="flex flex-col gap-1.5 flex-1">
                  <div className="h-3.5 w-48 rounded bg-[#C9DCF7]" />
                  <div className="h-3 w-64 rounded bg-[#C9DCF7]/60" />
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <div className="h-2 w-2 rounded-full bg-[#0E6BD8] animate-bounce" style={{ animationDelay: '0ms' }} />
                  <div className="h-2 w-2 rounded-full bg-[#0E6BD8] animate-bounce" style={{ animationDelay: '150ms' }} />
                  <div className="h-2 w-2 rounded-full bg-[#0E6BD8] animate-bounce" style={{ animationDelay: '300ms' }} />
                </div>
              </div>

              {/* KPI cards skeleton */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[...Array(4)].map((_, i) => (
                  <div key={i} className="bg-[#F8FAFD] border border-warm-border rounded-xl p-3 flex flex-col gap-2">
                    <div className="h-2.5 w-16 rounded bg-[#DCE3F0]" />
                    <div className="h-6 w-20 rounded bg-[#DCE3F0]" />
                    <div className="h-2.5 w-24 rounded bg-[#DCE3F0]/60" />
                  </div>
                ))}
              </div>

              {/* Factor decomposition table skeleton */}
              <div className="border border-warm-border rounded-xl overflow-hidden bg-white shadow-2xs">
                <div className="px-4 py-3 bg-[#F8FAFD] border-b border-warm-border flex items-center gap-2">
                  <div className="h-4 w-4 rounded bg-[#DCE3F0]" />
                  <div className="h-3.5 w-48 rounded bg-[#DCE3F0]" />
                </div>
                <div className="divide-y divide-warm-border/30">
                  {[...Array(7)].map((_, i) => (
                    <div key={i} className="flex items-center gap-4 px-4 py-3">
                      <div className="h-3 rounded bg-[#DCE3F0]" style={{ width: `${60 + (i % 3) * 20}px` }} />
                      <div className="h-3 rounded bg-[#DCE3F0] flex-1" style={{ maxWidth: `${120 + (i % 4) * 30}px` }} />
                      <div className="h-3 w-14 rounded bg-[#DCE3F0] ml-auto" />
                      <div className="h-3 w-14 rounded bg-[#DCE3F0]" />
                      <div className="h-3 w-10 rounded bg-[#E9F7F0]" />
                      <div className="h-3 w-12 rounded bg-[#C9DCF7]" />
                    </div>
                  ))}
                </div>
              </div>

              <p className="text-center text-[11px] text-warm-muted tabular-nums">
                Building World Model — analysing benchmarks and optimising factors…
              </p>
            </div>
          ) : !latestBatchModel || !modelTree ? (
            <EmptyModel
              title={scenarioCount > 0 ? 'No breakdown for the latest scenario' : 'No world model yet'}
              text={scenarioCount > 0
                ? 'The table changed after it was solved, so its row by row figures no longer apply. Set the goal again to see them.'
                : 'Set a goal for your table. The world model then shows which rows carry the change.'}
              action={{ label: 'Go to the table', fn: () => setTableWorkspaceViewMode('grid') }}
            />
          ) : (
          <div className="flex flex-col gap-4">
          {/* Sub-view switcher: drivers matrix vs draggable tree */}
          <div className="flex items-center justify-between gap-2 flex-wrap shrink-0">
            <div className="v-seg" role="group" aria-label="World model view">
              <button aria-pressed={worldModelSubView === 'matrix'} onClick={() => setWorldModelSubView('matrix')} data-testid="wm-matrix">
                <LayoutGrid />Drivers
              </button>
              <button aria-pressed={worldModelSubView === 'tree'} onClick={() => setWorldModelSubView('tree')} data-testid="wm-tree">
                <Network />Tree
              </button>
            </div>
            <button
              onClick={() => go('results')}
              className="v-btn ghost sm"
            >
              Open results<ArrowRight />
            </button>
          </div>

          {worldModelSubView === 'tree' ? (
            <div className="flex-1 min-h-[460px] flex rounded-[10px] overflow-hidden">
              <div className="flex-1 min-w-0">
                <TreeCanvas
                  tree={modelTree}
                  layoutKey={`tree:${latestBatchModel.scenario_id}`}
                  rows={modelRows}
                  onOpen={setOpenTreeRow}
                  selectedId={openTreeRow?.id}
                  height="100%"
                />
              </div>
              {treeInspector.shown && <RowInspector row={treeInspector.shown} closing={treeInspector.closing} onClose={() => setOpenTreeRow(null)} />}
            </div>
          ) : (
            <div className="flex gap-0 min-h-0">
              <div className="flex-1 min-w-0 flex flex-col gap-4">
                <ResultsKpis wm={latestBatchModel} />
                <Breakdown rows={modelRows} onOpen={setOpenTreeRow} selectedId={openTreeRow?.id} />
              </div>
              {treeInspector.shown && <RowInspector row={treeInspector.shown} closing={treeInspector.closing} onClose={() => setOpenTreeRow(null)} />}
            </div>
          )}
          </div>
          )}
        </div>
      ) : hasValidWorkspaceTable && workspaceTable ? (
        <>
          <ConfigureBar />
          <CombinedSpreadsheetTable
            table={workspaceTable}
            triggerToast={triggerToast}
            lockableLabels={lockableLabels}
            lockedLabels={lockedLabels}
            onToggleLock={toggleConfigureLock}
            lockDisabled={configureStep?.submitting}
          />
        </>
      ) : (
        /* ── Structured Spreadsheet View (Fallback Visual Table Model) ── */
        <div className="v-end flex-1 min-h-0 overflow-auto custom-scrollbar w-full relative">
          {/* Legend Ribbon */}
          <div className="sticky left-0 z-20 flex items-center justify-between gap-3 px-4 py-1.5 bg-white border-b border-[#E9EEF6] text-[10.5px] tabular-nums select-none">
            <div className="flex items-center gap-3">
              <span className="flex items-center gap-1.5 text-warm-muted/70">
                <span className="w-2 h-2 rounded-xs bg-[#DCE3F0] inline-block" />
                <span>Historical Actuals</span>
              </span>
              <span className="flex items-center gap-1.5 text-[#0B5FBF] font-semibold bg-[#EEF4FD] px-2 py-0.5 rounded border border-[#C9DCF7]/60">
                <Sparkles className="h-2.5 w-2.5 text-[#0E6BD8]" />
                <span>Projected</span>
              </span>
            </div>
            <span className="text-[10px] text-warm-muted/50 italic hidden md:inline">
              First col &amp; header row are frozen
            </span>
          </div>

          <table className="w-full border-separate border-spacing-0 font-sans text-left select-text">
            {/* Table Header — 2 rows: group labels + year labels */}
            <thead className="sticky top-0 z-20">
              {/* Row 1: Group banners */}
              <tr style={{ background: '#F8FAFD' }}>
                <th
                  rowSpan={2}
                  className="sticky left-0 z-30 py-3 px-4 w-[260px] min-w-[220px] max-w-[300px] text-left align-bottom border-b-2 border-[#0D1640]/20 border-r border-[#E9EEF6]"
                  style={{ background: '#F8FAFD', boxShadow: '2px 0 4px -1px rgba(0,0,0,0.06)' }}
                >
                  <span className="text-[11.5px] font-bold text-[#0D1640]">Metric</span>
                </th>
                {/* Historical Group Banner */}
                {(visualTable?.years?.historical || []).length > 0 && (
                  <th
                    colSpan={(visualTable?.years?.historical || []).length}
                    className="py-2 px-3 text-center text-[11.5px] font-semibold text-[#4A5677]   tabular-nums border-b border-[#E9EEF6]"
                    style={{ background: '#F8FAFD' }}
                  >
                    Historical
                  </th>
                )}
                {/* Projected Group Banner */}
                {(visualTable?.years?.projected || []).length > 0 && (
                  <th
                    colSpan={(visualTable?.years?.projected || []).length}
                    className="py-2 px-3 text-center text-[11.5px] font-semibold text-[#0B5FBF]   tabular-nums border-b-2 border-[#0E6BD8] border-l border-dashed border-[#0E6BD8]/30"
                    style={{ background: '#EEF4FD' }}
                  >
                    <div className="flex items-center justify-center gap-1">
                      <Sparkles className="h-3 w-3 text-[#0E6BD8]" />
                      <span>
                        Projected
                      </span>
                    </div>
                  </th>
                )}
              </tr>

              {/* Row 2: Year labels */}
              <tr>
                {allYears.map(yr => {
                  const projYears = visualTable?.years?.projected || [];
                  const isProj = projYears.includes(yr);
                  const isFirstProj = isProj && yr === projYears[0];
                  return (
                    <th
                      key={yr}
                      className={`py-2 px-3 text-right text-[11px] font-bold tabular-nums min-w-[90px] border-b-2 ${
                        isProj
                          ? `text-[#0B5FBF] border-[#0E6BD8] ${isFirstProj ? 'border-l border-dashed border-[#0E6BD8]/30' : ''}`
                          : 'text-[#0D1640] border-[#0D1640]/20'
                      }`}
                      style={{ background: isProj ? '#EEF4FD' : '#F8FAFD' }}
                    >
                      {yr}
                    </th>
                  );
                })}
              </tr>
            </thead>

            {/* Table Body */}
            <tbody className="text-[12px]">
              {sections.map((sectionName, sIdx) => {
                const sectionRows = activeTableRows.filter(r => r.section === sectionName);

                return (
                  <React.Fragment key={sectionName}>
                    {/* Section Divider Row */}
                    <tr>
                      <td
                        colSpan={allYears.length + 1}
                        className={`py-0 ${sIdx > 0 ? 'border-t-[1.5px] border-[#DCE3F0]' : ''}`}
                      >
                        <div className="sticky left-0 flex items-center gap-2 px-4 py-1.5 bg-[#F1F4FA]">
                          <span className="h-3 w-[2.5px] rounded-full bg-[#0E6BD8]/70 shrink-0" />
                          <span className="text-[11.5px] font-semibold text-[#4A5677]   tabular-nums">{sectionName}</span>
                          <span className="ml-auto text-[9.5px] text-warm-muted/40 tabular-nums">{sectionRows.length}</span>
                        </div>
                      </td>
                    </tr>

                    {/* Data Rows */}
                    {sectionRows.map((row, rIdx) => {
                      const isFirstRow = rIdx === 0;
                      const isEven = rIdx % 2 === 0;

                      return (
                        <tr key={row.id} className="group">
                          {/* Fixed First Column: Row Name */}
                          <td
                            title={row.name}
                            className={`sticky left-0 z-10 py-[7px] px-4 text-[12px] font-medium leading-snug border-r border-[#E9EEF6] border-b border-[#F1F4FA] truncate max-w-[300px] text-[#0D1640] group-hover:text-[#0B5FBF] ${
                              isEven
                                ? 'bg-white group-hover:bg-[#F4F8FE]'
                                : 'bg-[#F8FAFD] group-hover:bg-[#F4F8FE]'
                            }`}
                            style={{ boxShadow: '2px 0 4px -1px rgba(0,0,0,0.05)' }}
                          >
                            {row.name}
                          </td>

                          {/* Data Cells */}
                          {allYears.map(yr => {
                            const projYears = visualTable?.years?.projected || [];
                            const isProjected = projYears.includes(yr);
                            const isFirstProj = isProjected && yr === projYears[0];
                            const isEditing = editingCell?.rowId === row.id && editingCell?.year === yr;
                            const cellVal = row.values[yr];

                            return (
                              <td
                                key={yr}
                                onDoubleClick={() => {
                                  setEditingCell({ rowId: row.id, year: yr });
                                  setEditValue(String(cellVal ?? ''));
                                }}
                                title={`${yr}: ${formatNumber(cellVal, !!row.isCurrency, isFirstRow)}`}
                                className={`py-[7px] px-3 text-right tabular-nums text-[12px] tabular-nums tracking-tight cursor-pointer border-b border-[#F1F4FA] ${
                                  isProjected
                                    ? `text-[#0B4FA0] font-semibold ${isFirstProj ? 'border-l border-dashed border-[#0E6BD8]/30' : ''} ${
                                        isEven
                                          ? 'bg-[#F8FAFD] group-hover:bg-[#D6E6FB]'
                                          : 'bg-[#EEF4FD] group-hover:bg-[#D6E6FB]'
                                      }`
                                    : `text-[#0D1640] ${
                                        isEven
                                          ? 'bg-white group-hover:bg-[#F4F8FE]'
                                          : 'bg-[#F8FAFD] group-hover:bg-[#F4F8FE]'
                                      }`
                                } ${isEditing ? '!bg-white !p-0' : flash(`${row.id}|${yr}`)}`}
                              >
                                {isEditing ? (
                                  <input
                                    type="text"
                                    autoFocus
                                    onFocus={e => e.target.select()}
                                    value={editValue}
                                    onChange={(e) => setEditValue(e.target.value)}
                                    onBlur={() => handleCellEditSubmit(row.id, yr)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') handleCellEditSubmit(row.id, yr);
                                      if (e.key === 'Escape') setEditingCell(null);
                                    }}
                                    className="w-full h-full text-right tabular-nums text-[12px] bg-white border-2 border-[#0E6BD8] rounded px-2 py-1.5 outline-none"
                                  />
                                ) : (
                                  <div className="flex items-center justify-end gap-1">
                                    <span>{formatNumber(cellVal, !!row.isCurrency, isFirstRow)}</span>
                                  </div>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </React.Fragment>
                );
              })}
            </tbody>

            {/* Totals Footer */}
            {Object.keys(columnTotals).length > 0 && (
              <tfoot className="sticky bottom-0 z-20">
                <tr className="border-t-2 border-[#B9C4D8]">
                  <td
                    className="sticky left-0 z-30 py-2.5 px-4 text-[11px] font-semibold text-[#0D1640]  tabular-nums border-r border-[#D4CFC6]"
                    style={{ background: '#DCE3F0', boxShadow: '2px 0 4px -1px rgba(0,0,0,0.07)' }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span>Total</span>
                      <span className="text-[9px] text-[#4A5677] font-normal font-sans normal-case bg-white/60 px-1.5 py-0.5 rounded border border-white/80">Σ sum</span>
                    </div>
                  </td>
                  {allYears.map(yr => {
                    const projYears = visualTable?.years?.projected || [];
                    const isProj = projYears.includes(yr);
                    const isFirstProj = isProj && yr === projYears[0];
                    return (
                      <td
                        key={yr}
                        className={`py-2.5 px-3 text-right font-bold tabular-nums text-[12px] ${
                          isProj
                            ? `text-[#0B4FA0] ${isFirstProj ? 'border-l border-dashed border-[#0E6BD8]/40' : ''}`
                            : 'text-[#0D1640]'
                        } ${flash(`total|${yr}`)}`}
                        style={{ background: isProj ? '#C9DCF7' : '#DCE3F0' }}
                      >
                        {hasCurrencyRow ? '$' : ''}{formatNumber(columnTotals[yr], false, false)}
                      </td>
                    );
                  })}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
      </div>

      {/* ── Bottom Status Bar (the design and file tables have their own) ── */}
      {!showDesign && !hasValidWorkspaceTable && activeTableRows.length > 0 && tableWorkspaceViewMode === 'grid' && (
      <div className="shrink-0 px-4 py-2 border-t border-[#E9EEF6] flex items-center justify-between gap-3 text-[10.5px] text-[#A09890] tabular-nums select-none" style={{ background: '#F4F7FC' }}>
        <div className="flex items-center gap-3">
          <span className="hidden sm:inline">Double-click any cell to edit</span>
        </div>
        <span>{activeTableRows.length} rows · {allYears.length} periods</span>
      </div>
      )}

    </div>
  );
}
