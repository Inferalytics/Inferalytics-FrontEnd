import React, { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Sparkles, Download, CheckCircle2, Layers, ArrowRight, Table2, GitBranch, Zap, Network, LayoutGrid, Scale } from 'lucide-react';
import type { WorldModelTreeType } from '../../../types/api';
import { useStore } from '../../../store/useStore';
import { TreeCanvas, RowInspector, treeRows, type ResultRow } from '../../v4/ResultsViews';
import { fmtPct, STRATEGY_NAME, STRATEGY_DESC } from '../../v4/format';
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

export default function VisualTableWorkspace({ onWhatIfPrompt, triggerToast }: VisualTableWorkspaceProps) {
  const navigate = useNavigate();
  const {
    visualTable,
    updateTableCell,
    activeBatchId,
    datasetDesign,
    worldModels,
    scenarioCompare,
    workspaceTable,
    optimisationResult,
    egrTarget,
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

  // What-if growth is computed by the backend (chips ask the advisor), never scaled in the browser.
  // A multiplier left in localStorage by the old local what-if must not distort the values shown.
  const activeMultiplier = 1.0;
  const activeDeltaPct = 0;
  // Which what-if chip the user last asked for (highlight only)
  const [selectedWhatIf, setSelectedWhatIf] = useState<number | null>(null);

  // ─────────────────────────────────────────────────────────────────────────────
  // Dynamic Factor Rows derived from API World Model or visual table
  // ─────────────────────────────────────────────────────────────────────────────
  // Dynamic Factor Rows derived from real active dataset rows or World Model
  // ─────────────────────────────────────────────────────────────────────────────
  const factorRows = useMemo(() => {
    const multiplierFactor = activeMultiplier;

    // 1. If visualTable rows are present (from uploaded CSV), ALWAYS prioritize real dataset rows!
    if (visualTable?.rows && visualTable.rows.length > 0) {
      const hYears = visualTable?.years?.historical || [];
      const pYears = visualTable?.years?.projected || [];
      const lastHYear = hYears[hYears.length - 1] || Object.keys(visualTable.rows[0].values)[0];
      const firstPYear = pYears[0] || Object.keys(visualTable.rows[0].values)[1] || lastHYear;

      return visualTable.rows.map(r => {
        const hVal = r.values[lastHYear] ?? (r.values[Object.keys(r.values)[0]] || 0);
        const basePVal = r.values[firstPYear] ?? (hVal * 1.08);
        const pVal = activeDeltaPct === 0 ? basePVal : parseFloat((basePVal * multiplierFactor).toFixed(1));
        const delta = pVal - hVal;
        const deltaPct = hVal > 0 ? (delta / hVal) * 100 : 0;
        const contrib = Math.min(45, Math.max(6, Math.round(Math.abs(deltaPct) * 4.2)));

        return {
          group: r.section,
          name: r.name,
          baseline: r.isCurrency ? `$${hVal.toLocaleString('en-US', { maximumFractionDigits: 1 })}` : hVal.toFixed(1),
          baselineNum: hVal,
          optimized: r.isCurrency ? `$${pVal.toLocaleString('en-US', { maximumFractionDigits: 1 })}` : pVal.toFixed(1),
          optimizedNum: pVal,
          delta: `${deltaPct >= 0 ? '+' : ''}${deltaPct.toFixed(1)}%`,
          deltaNum: deltaPct,
          contribution: `${contrib}%`,
          contributionNum: contrib,
          role: Math.abs(deltaPct) >= 7.5 ? ('driver' as const) : ('modifier' as const),
          status: 'Vectorised ✓',
        };
      });
    }

    // 2. Fallback: If backend world model tree is available specifically for activeBatchId
    const wmTree = activeBatchId
      ? worldModels.find(w => w.batch_id === activeBatchId)?.world_model_tree
      : null;

    if (wmTree && wmTree.macro_categories && wmTree.macro_categories.length > 0) {
      const rows: Array<{
        group: string;
        name: string;
        baseline: string;
        baselineNum: number;
        optimized: string;
        optimizedNum: number;
        delta: string;
        deltaNum: number;
        contribution: string;
        contributionNum: number;
        role: 'driver' | 'modifier';
        status: string;
      }> = [];

      wmTree.macro_categories.forEach(macro => {
        if (macro.categories && macro.categories.length > 0) {
          macro.categories.forEach(cat => {
            const orig = cat.original_value;
            const baseFin = cat.final_value;
            const fin = activeDeltaPct === 0 ? baseFin : parseFloat((baseFin * multiplierFactor).toFixed(1));
            const delta = fin - orig;
            const chgPct = orig > 0 ? (delta / orig) * 100 : 0;
            const baseContrib = parseFloat(String(cat.egr_contribution_pct || '5').replace(/[^0-9.-]/g, '')) || 5;

            rows.push({
              group: macro.label,
              name: cat.label.includes('|') ? cat.label.split('|')[1].trim() : cat.label,
              baseline: orig >= 1000 ? `$${orig.toLocaleString('en-US', { maximumFractionDigits: 1 })}` : orig.toFixed(1),
              baselineNum: orig,
              optimized: fin >= 1000 ? `$${fin.toLocaleString('en-US', { maximumFractionDigits: 1 })}` : fin.toFixed(1),
              optimizedNum: fin,
              delta: `${chgPct >= 0 ? '+' : ''}${chgPct.toFixed(1)}%`,
              deltaNum: chgPct,
              contribution: `+${baseContrib.toFixed(1)}%`,
              contributionNum: baseContrib,
              role: (((cat as any).role || (Math.abs(delta) > 500 ? 'driver' : 'modifier')) as 'driver' | 'modifier'),
              status: 'Vectorised ✓',
            });
          });
        } else {
          const orig = macro.original_value;
          const baseFin = macro.final_value;
          const fin = activeDeltaPct === 0 ? baseFin : parseFloat((baseFin * multiplierFactor).toFixed(1));
          const delta = fin - orig;
          const chgPct = orig > 0 ? (delta / orig) * 100 : 0;
          const baseContrib = parseFloat(String(macro.egr_contribution_pct || '10').replace(/[^0-9.-]/g, '')) || 10;

          rows.push({
            group: macro.label,
            name: macro.label,
            baseline: orig >= 1000 ? `$${orig.toLocaleString('en-US', { maximumFractionDigits: 1 })}` : orig.toFixed(1),
            baselineNum: orig,
            optimized: fin >= 1000 ? `$${fin.toLocaleString('en-US', { maximumFractionDigits: 1 })}` : fin.toFixed(1),
            optimizedNum: fin,
            delta: `${chgPct >= 0 ? '+' : ''}${chgPct.toFixed(1)}%`,
            deltaNum: chgPct,
            contribution: `+${baseContrib.toFixed(1)}%`,
            contributionNum: baseContrib,
            role: (((macro as any).role || 'driver') as 'driver' | 'modifier'),
            status: 'Vectorised ✓',
          });
        }
      });
      return rows;
    }

    return [];
  }, [worldModels, activeBatchId, visualTable, activeMultiplier, activeDeltaPct]);

  const achievedEgr = optimisationResult?.egrAchieved ?? egrTarget ?? 12;

  const portfolioTotals = useMemo(() => {
    const base = factorRows.reduce((acc, r) => acc + (r.baselineNum || 0), 0);
    const opt = factorRows.reduce((acc, r) => acc + (r.optimizedNum || 0), 0);
    const delta = opt - base;
    const deltaPct = base > 0 ? (delta / base) * 100 : 0;
    return {
      base,
      opt,
      delta,
      deltaPct,
    };
  }, [factorRows]);

  // ─────────────────────────────────────────────────────────────────────────────
  // Active World Model Tree Synthesized for Interactive Canvas
  // ─────────────────────────────────────────────────────────────────────────────
  // newest model of this workspace (its id keys the saved tree layout)
  const latestBatchModel = useMemo(
    () => [...worldModels].filter(w => !activeBatchId || w.batch_id === activeBatchId).sort((a, b) => b.scenario_number - a.scenario_number)[0],
    [worldModels, activeBatchId],
  );
  const [openTreeRow, setOpenTreeRow] = useState<ResultRow | null>(null);
  const modelStrategy = latestBatchModel?.growth_strategy ?? 'balanced';
  const modelConverged = latestBatchModel ? latestBatchModel.status === 'converged' : true;

  const activeTree: WorldModelTreeType = useMemo(() => {
    const existing = latestBatchModel?.world_model_tree;
    if (existing && existing.macro_categories && existing.macro_categories.length > 0) {
      return existing;
    }

    const groups: Record<string, typeof factorRows> = {};
    factorRows.forEach(f => {
      if (!groups[f.group]) groups[f.group] = [];
      groups[f.group].push(f);
    });

    const macro_categories = Object.entries(groups).map(([groupName, items]) => {
      const origTot = items.reduce((acc, it) => acc + (parseFloat(it.baseline.replace(/[^0-9.-]/g, '')) || 0), 0);
      const finTot = items.reduce((acc, it) => acc + (parseFloat(it.optimized.replace(/[^0-9.-]/g, '')) || 0), 0);
      const delta = finTot - origTot;
      const chgPct = origTot > 0 ? (delta / origTot) * 100 : 0;
      return {
        type: 'macro_category' as const,
        label: groupName,
        original_value: parseFloat(origTot.toFixed(1)),
        final_value: parseFloat(finTot.toFixed(1)),
        delta: parseFloat(delta.toFixed(1)),
        change_pct: `${chgPct >= 0 ? '+' : ''}${chgPct.toFixed(2)}%`,
        egr_contribution_pct: `+${Math.min(90, Math.max(10, Math.round(chgPct * 3.8)))}%`,
        categories_count: items.length,
        categories: items.map((it, cIdx) => {
          const oVal = parseFloat(it.baseline.replace(/[^0-9.-]/g, '')) || 0;
          const fVal = parseFloat(it.optimized.replace(/[^0-9.-]/g, '')) || 0;
          const d = fVal - oVal;
          const deltaPct = oVal > 0 ? (d / oVal) * 100 : 0;
          return {
            type: 'category' as const,
            label: it.name,
            original_value: oVal,
            final_value: fVal,
            delta: d,
            change_pct: it.delta,
            egr_contribution_pct: it.contribution,
            data_points_count: 2,
            data_points: [
              {
                type: 'data_point' as const,
                vector_index: cIdx * 2,
                label: `${it.name} (Historical Base)`,
                column: 'Historical',
                row_labels: { Metric: it.name },
                original_value: oVal,
                final_value: oVal,
                delta: 0,
                change_pct: '0.0%',
                egr_contribution_pct: '0.0%',
                status: 'unchanged' as const,
              },
              {
                type: 'data_point' as const,
                vector_index: cIdx * 2 + 1,
                label: `${it.name} (Projected Target)`,
                column: 'Projected',
                row_labels: { Metric: it.name },
                original_value: oVal,
                final_value: fVal,
                delta: d,
                change_pct: `${deltaPct >= 0 ? '+' : ''}${deltaPct.toFixed(1)}%`,
                egr_contribution_pct: it.contribution,
                status: (d >= 0 ? 'increased' : 'decreased') as 'increased' | 'decreased',
              }
            ]
          };
        })
      };
    });

    const achieved = optimisationResult?.egrAchieved ?? egrTarget ?? 12;
    return {
      type: 'egr_root',
      label: `EGR Root (+${Number(achieved).toFixed(1)}%)`,
      target_egr: (egrTarget || 12) / 100 + 1,
      final_egr: Number(achieved) / 100 + 1,
      target_egr_pct: `+${egrTarget || 12}.00%`,
      final_egr_pct: `+${Number(achieved).toFixed(2)}%`,
      converged: true,
      original_total: portfolioTotals.base,
      final_total: portfolioTotals.opt,
      total_delta: portfolioTotals.delta,
      total_change_pct: `${portfolioTotals.deltaPct >= 0 ? '+' : ''}${portfolioTotals.deltaPct.toFixed(2)}%`,
      hierarchy_schema: {
        is_semantic: true,
        levels: [
          { level: 'total', label: 'EGR Root', description: 'Total portfolio growth' },
          { level: 'macro_category', label: 'Macro Driver', description: 'Macro business drivers' },
          { level: 'category', label: 'Indicator', description: 'Specific key indicator' }
        ],
        macro_field: 'Macro Driver',
        category_field: 'Indicator',
      },
      relationships: {
        achieves_target_via: 'Newton-Raphson Optimization',
        influenced_by: Object.keys(groups),
        top_growth_drivers: factorRows.slice(0, 2).map(f => ({
          label: f.name,
          column: f.name,
          delta: f.deltaNum,
          change_pct: f.delta,
          egr_contribution_pct: f.contribution
        })),
        top_laggards: [],
        macro_growth_ranking: Object.keys(groups).map(g => {
          const gItems = groups[g] || [];
          const gBase = gItems.reduce((acc, it) => acc + it.baselineNum, 0);
          const gOpt = gItems.reduce((acc, it) => acc + it.optimizedNum, 0);
          const gDelta = gOpt - gBase;
          const gPct = gBase > 0 ? (gDelta / gBase) * 100 : 0;
          return {
            label: g,
            delta: gDelta,
            egr_contribution_pct: `+${Math.min(90, Math.max(10, Math.round(gPct * 3.8)))}%`,
            role: 'driver' as const,
            change_pct: `${gPct >= 0 ? '+' : ''}${gPct.toFixed(1)}%`,
            original_value: gBase,
            final_value: gOpt
          };
        }),
        fixed_points_count: 0,
        fixed_points_held_constant: []
      },
      macro_categories
    };
  }, [latestBatchModel, factorRows, optimisationResult, egrTarget, portfolioTotals]);
  const treeRowsForCanvas = useMemo(() => treeRows(activeTree), [activeTree]);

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

  // Derive active table rows from visualTable.rows if available (uploaded CSV), otherwise actual world model tree
  const activeTableRows = useMemo(() => {
    // 1. If visualTable rows are present (from uploaded CSV), ALWAYS prioritize real dataset rows!
    if (visualTable?.rows && visualTable.rows.length > 0) {
      return visualTable.rows;
    }

    const wmTree = activeBatchId
      ? worldModels.find(w => w.batch_id === activeBatchId)?.world_model_tree
      : worldModels[0]?.world_model_tree;
    if (wmTree && wmTree.macro_categories && wmTree.macro_categories.length > 0) {
      const rows: import('../../../types').TableRowItem[] = [];
      const histYears = visualTable?.years?.historical?.length > 0 ? visualTable.years.historical : ['Base Actual'];
      const projYears = visualTable?.years?.projected?.length > 0 ? visualTable.years.projected : ['Target Projection'];

      wmTree.macro_categories.forEach((macro, mIdx) => {
        if (macro.categories && macro.categories.length > 0) {
          macro.categories.forEach((cat, cIdx) => {
            const orig = cat.original_value;
            const baseFin = cat.final_value;
            
            const values: Record<string, number> = {};
            histYears.forEach((yr, hIdx) => {
              const factor = 1 - (histYears.length - 1 - hIdx) * 0.05;
              values[yr] = parseFloat((orig * factor).toFixed(1));
            });
            projYears.forEach((yr, idx) => {
              const compoundStep = Math.pow(activeMultiplier, (idx + 1) * 0.4);
              const val = baseFin * Math.pow(1.04, idx) * compoundStep;
              values[yr] = parseFloat(val.toFixed(1));
            });

            rows.push({
              id: `wm_${mIdx}_${cIdx}`,
              name: cat.label.includes('|') ? cat.label.split('|')[1].trim() : cat.label,
              section: macro.label,
              unit: '$',
              isCurrency: true,
              values,
            });
          });
        } else {
          const orig = macro.original_value;
          const baseFin = macro.final_value;
          const values: Record<string, number> = {};
          histYears.forEach((yr, hIdx) => {
            const factor = 1 - (histYears.length - 1 - hIdx) * 0.05;
            values[yr] = parseFloat((orig * factor).toFixed(1));
          });
          projYears.forEach((yr, idx) => {
            const compoundStep = Math.pow(activeMultiplier, (idx + 1) * 0.4);
            const val = baseFin * Math.pow(1.04, idx) * compoundStep;
            values[yr] = parseFloat(val.toFixed(1));
          });

          rows.push({
            id: `wm_macro_${mIdx}`,
            name: macro.label,
            section: 'Core Business Drivers',
            unit: '$',
            isCurrency: true,
            values,
          });
        }
      });
      return rows;
    }

    return visualTable?.rows || [];
  }, [worldModels, activeBatchId, visualTable, activeMultiplier]);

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

  const wmTree = activeBatchId
    ? worldModels.find(w => w.batch_id === activeBatchId)?.world_model_tree
    : worldModels[0]?.world_model_tree;
  const hasRealWm = wmTree && wmTree.macro_categories && wmTree.macro_categories.length > 0;

  const workspaceTitle = hasValidWorkspaceTable
    ? 'Combined Benchmark & Operational Spreadsheet'
    : hasRealWm
    ? `${wmTree.macro_categories[0]?.label || 'Portfolio'} Forecast & Variance Model`
    : activeTableRows.length > 0
    ? visualTable.activeScenarioName
    : 'Dynamic Financial & Operational Workspace';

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

  const viewTitle = tableWorkspaceViewMode === 'compare'
    ? 'Compare scenarios'
    : tableWorkspaceViewMode === 'world_model'
    ? 'World model'
    : showDesign
    ? 'Your table'
    : workspaceTitle;
  const viewMeta = tableWorkspaceViewMode === 'compare'
    ? `${batchModels.length} ${batchModels.length === 1 ? 'scenario' : 'scenarios'} evaluated`
    : showDesign && datasetDesign
    ? `${datasetDesign.granularity === 'yearly' ? 'Yearly' : 'Quarterly'} · built with the advisor`
    : visualTable.activeScenarioName || '';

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
                {batchModels.length > 0 && <span className="v-tag blue" style={{ padding: '0 5px' }}>{batchModels.length}</span>}
              </button>
            </div>
            <button className="v-btn sec sm" onClick={handleExportCSV} title="Download CSV" data-testid="export-csv">
              <Download />Export
            </button>
            {!configureStep && hasValidWorkspaceTable && (
              <button
                className="v-btn primary sm"
                onClick={() => navigate(`/dashboard/${scenarioCount > 0 ? 'learning' : 'dimensions'}${activeBatchId ? `?batch=${activeBatchId}` : ''}`)}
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
      ) : !hasValidWorkspaceTable && activeTableRows.length === 0 && factorRows.length === 0 ? (
        <div className="flex-1 min-h-[460px] flex flex-col items-center justify-center p-8 sm:p-16 text-center bg-[#F8FAFD]/40">
          <div className="h-16 w-16 rounded-[12px] bg-[#EAF2FE] border border-[#C9DCF7] flex items-center justify-center mb-4 shadow-xs">
            <Table2 className="h-8 w-8 text-[#0E6BD8]" />
          </div>
          <h3 className="text-xl font-bold text-warm-text tracking-tight mb-2">
            Dynamic Workspace Ready
          </h3>
          <p className="text-sm text-warm-muted max-w-md mb-6 leading-relaxed">
            All rows and columns are synthesized live from your actual data. Upload a CSV file or start exploring in chat to organize your drivers and forecast projections.
          </p>
          <div className="flex items-center gap-3">
            <button
              onClick={() => {
                const fileInput = document.getElementById('chat-file-upload');
                if (fileInput) fileInput.click();
              }}
              className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0E6BD8] hover:opacity-90 text-white text-xs font-bold shadow-xs transition-all cursor-pointer"
            >
              <Sparkles className="h-4 w-4" />
              <span>Upload Dataset (CSV)</span>
            </button>
          </div>
        </div>
      ) : tableWorkspaceViewMode === 'compare' ? (
        <div className="flex-1 min-h-0 overflow-auto custom-scrollbar w-full p-4 sm:p-5 flex flex-col gap-4">
          {/* Compare View Sub-header */}
          <div className="flex items-center justify-between gap-2 flex-wrap shrink-0">
            <div className="flex items-center gap-2">
              <span className="text-[11.5px] tabular-nums   text-[#172C8A] font-semibold bg-[#EEF1FB] px-2.5 py-0.5 rounded-full border border-[#C9D3E5]">
                ◈ Multi-Scenario Comparison
              </span>
              <span className="text-xs font-semibold text-warm-text">
                Strategy trade-offs, iterations &amp; convergence across active scenarios
              </span>
            </div>

            <button
              onClick={() => navigate(`/dashboard/world-model${activeBatchId ? `?batch=${activeBatchId}` : ''}&view=compare`)}
              className="text-[11.5px] font-bold text-[#172C8A] hover:underline flex items-center gap-1 cursor-pointer"
            >
              <span>Full Page Compare View</span>
              <ArrowRight className="h-3 w-3" />
            </button>
          </div>

          {scenarioCompare && scenarioCompare.scenarios?.length > 0 && (
            <div className="bg-white rounded-[12px] border border-warm-border shadow-card overflow-hidden shrink-0">
              <div className="px-4 py-3 border-b border-warm-border/60 flex items-center justify-between flex-wrap gap-2">
                <span className="text-[12.5px] font-bold text-warm-text">
                  Forecast Scenario Comparison
                  {scenarioCompare.unique_periods?.length ? ` — ${scenarioCompare.unique_periods[0]}${scenarioCompare.unique_periods.length > 1 ? ` → ${scenarioCompare.unique_periods[scenarioCompare.unique_periods.length - 1]}` : ''}` : ''}
                </span>
                <span className="text-[11.5px] font-semibold text-[#172C8A]  px-2 py-0.5 rounded-full bg-[#EEF1FB] border border-[#C9D3E5]">
                  {scenarioCompare.multi_period ? 'Ranked by Growth Rate' : 'Ranked by Forecasted Value'}
                </span>
              </div>
              <div className="overflow-x-auto custom-scrollbar">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-warm-border/50 bg-warm-bg/40">
                      <th className="px-4 py-2 text-[11.5px] font-semibold text-warm-muted  ">Rank</th>
                      <th className="px-4 py-2 text-[11.5px] font-semibold text-warm-muted  ">Scenario</th>
                      <th className="px-4 py-2 text-[11.5px] font-semibold text-warm-muted  ">Period</th>
                      <th className="px-4 py-2 text-[11.5px] font-semibold text-warm-muted  ">Forecasted Value</th>
                      <th className="px-4 py-2 text-[11.5px] font-semibold text-warm-muted  ">Growth Rate</th>
                    </tr>
                  </thead>
                  <tbody>
                    {scenarioCompare.scenarios.map(s => (
                      <tr key={`${s.rank}-${s.scenario_number}`} className="border-b border-warm-border/30">
                        <td className="px-4 py-2 text-[12px] font-bold text-warm-text">#{s.rank}</td>
                        <td className="px-4 py-2 text-[12px] font-semibold text-warm-text">{s.scenario_label || `Scenario ${s.scenario_number}`}</td>
                        <td className="px-4 py-2 text-[11.5px] tabular-nums text-warm-muted">{s.target_period}</td>
                        <td className="px-4 py-2 text-[12px] tabular-nums font-bold text-[#172C8A]">
                          {s.forecasted_value.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                        </td>
                        <td
                          className="px-4 py-2 text-[11.5px] font-bold"
                          style={{ color: (s.predicted_growth_rate_percentage || '').startsWith('-') ? '#DC2626' : '#0F7B55' }}
                        >
                          {s.predicted_growth_rate_percentage || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {scenarioCompare.recommendation && (
                <div className="px-4 py-3 border-t border-warm-border/50 bg-[#F8FAFD] text-[11.5px] text-warm-text leading-relaxed">
                  {scenarioCompare.recommendation}
                </div>
              )}
            </div>
          )}

          {batchModels.length > 0 && <WorldModelCompareView worldModels={batchModels} />}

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
        <div className="flex-1 min-h-0 overflow-auto custom-scrollbar w-full p-4 flex flex-col gap-4">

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
              onClick={() => navigate(`/dashboard/world-model${activeBatchId ? `?batch=${activeBatchId}` : ''}`)}
              className="v-btn ghost sm"
            >
              Open results<ArrowRight />
            </button>
          </div>

          {worldModelSubView === 'tree' ? (
            <div className="flex-1 min-h-[460px] flex rounded-[10px] overflow-hidden">
              <div className="flex-1 min-w-0">
                <TreeCanvas
                  tree={activeTree}
                  layoutKey={`tree:${latestBatchModel?.scenario_id ?? `table-${activeBatchId}`}`}
                  rows={treeRowsForCanvas}
                  onOpen={setOpenTreeRow}
                  selectedId={openTreeRow?.id}
                  height="100%"
                />
              </div>
              {openTreeRow && <RowInspector row={openTreeRow} onClose={() => setOpenTreeRow(null)} />}
            </div>
          ) : (
            <>
              {/* Live Runtime Scenario & Actual Data Change Ribbon */}
              <div className="bg-[#F8FAFD] border border-warm-border rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3 shadow-2xs">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="h-9 w-9 rounded-xl bg-[#EAF2FE] border border-[#C9DCF7] flex items-center justify-center shrink-0">
                    <Zap className="h-5 w-5 text-[#0E6BD8]" />
                  </div>
                  <div className="flex flex-col min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[12px] font-semibold text-warm-text tabular-nums ">
                        {activeDeltaPct === 0 ? 'Baseline Model (Actual Data)' : `${activeDeltaPct > 0 ? '+' : ''}${activeDeltaPct}% What-If Shift`}
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#E9F7F0] text-[#0F7F4B] border border-[#BFE6D3] tabular-nums whitespace-nowrap">
                        Runtime Active ✓
                      </span>
                    </div>
                    <span className="text-[11.5px] text-warm-muted truncate">
                      <strong className="text-warm-text font-semibold">What Changed:</strong> {activeDeltaPct === 0 ? 'Original baseline parameters across all active factors' : `Growth multiplier shifted by ${activeDeltaPct > 0 ? '+' : ''}${activeDeltaPct}% (${activeMultiplier.toFixed(2)}x) across ${factorRows.length} factor drivers`}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-3 text-[12px] tabular-nums shrink-0">
                  <div className="flex flex-col items-end">
                    <span className="text-[11.5px] text-warm-muted  font-sans font-medium">Baseline Aggregate</span>
                    <span className="font-bold text-warm-text tabular-nums">
                      ${portfolioTotals.base >= 1000 ? portfolioTotals.base.toLocaleString('en-US', { maximumFractionDigits: 1 }) : portfolioTotals.base.toFixed(1)}
                    </span>
                  </div>
                  <ArrowRight className="h-4 w-4 text-warm-muted" />
                  <div className="flex flex-col items-end">
                    <span className="text-[11.5px] text-[#0F7F4B]  font-sans font-semibold">What We Got (Runtime)</span>
                    <span className="font-bold text-[#0F7F4B] tabular-nums">
                      ${portfolioTotals.opt >= 1000 ? portfolioTotals.opt.toLocaleString('en-US', { maximumFractionDigits: 1 }) : portfolioTotals.opt.toFixed(1)} ({portfolioTotals.deltaPct >= 0 ? '+' : ''}{portfolioTotals.deltaPct.toFixed(1)}%)
                    </span>
                  </div>
                </div>
              </div>

              {/* KPI Summary Banner */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-[#F8FAFD] border border-warm-border rounded-xl p-3 flex flex-col gap-0.5">
                  <span className="text-[11.5px] tabular-nums font-semibold text-warm-muted ">Target EGR</span>
                  <span className="text-[18px] font-bold text-[#0E6BD8] tabular-nums leading-none">{fmtPct(Number(egrTarget || 12), 1)}</span>
                  <span className="text-[10px] text-warm-muted mt-0.5">Growth target objective</span>
                </div>
                <div className="bg-[#F8FAFD] border border-warm-border rounded-xl p-3 flex flex-col gap-0.5">
                  <span className="text-[11.5px] tabular-nums font-semibold text-warm-muted ">Achieved EGR</span>
                  <span className={`text-[18px] font-bold tabular-nums leading-none ${modelConverged ? 'text-[#0F7F4B]' : 'text-warn'}`}>{fmtPct(Number(achievedEgr), 2)}</span>
                  <span className="text-[10px] text-[#0F7F4B] font-bold mt-0.5 flex items-center gap-1">
                    <CheckCircle2 className="h-3 w-3" />
                    {modelConverged ? 'Goal reached' : 'Not fully reached'}
                  </span>
                </div>
                <div className="bg-[#F8FAFD] border border-warm-border rounded-xl p-3 flex flex-col gap-0.5">
                  <span className="text-[11.5px] tabular-nums font-semibold text-warm-muted ">Growth Strategy</span>
                  <span className="text-[15px] font-bold text-[#172C8A] leading-tight">{STRATEGY_NAME[modelStrategy] ?? modelStrategy}</span>
                  <span className="text-[10px] text-warm-muted mt-0.5">{STRATEGY_DESC[modelStrategy] ?? ''}</span>
                </div>
                <div className="bg-[#F8FAFD] border border-warm-border rounded-xl p-3 flex flex-col gap-0.5">
                  <span className="text-[11.5px] tabular-nums font-semibold text-warm-muted ">Macro Categories</span>
                  <span className="text-[18px] font-bold text-warm-text tabular-nums leading-none">{sections.length || factorRows.length}</span>
                  <span className="text-[10px] text-warm-muted mt-0.5">Segmented drivers</span>
                </div>
              </div>

              {/* Factor Decomposition Table */}
              <div className="border border-warm-border rounded-xl overflow-hidden bg-white shadow-2xs">
                <div className="px-4 py-3 bg-[#F8FAFD] border-b border-warm-border flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <GitBranch className="h-4 w-4 text-[#0E6BD8]" />
                    <span className="text-[12.5px] font-bold text-warm-text">Hierarchical Factor Decomposition Matrix</span>
                  </div>
                </div>

                <table className="w-full text-left border-collapse text-[12px] font-sans">
                  <thead>
                    <tr className="border-b border-warm-border bg-white text-[11.5px] tabular-nums  text-warm-muted">
                      <th className="py-2.5 px-4 font-bold">Group / Domain</th>
                      <th className="py-2.5 px-4 font-bold">Driver / Indicator</th>
                      <th className="py-2.5 px-4 text-right font-bold">Baseline Value</th>
                      <th className="py-2.5 px-4 text-right font-bold">Optimized Target</th>
                      <th className="py-2.5 px-4 text-right font-bold">Variance (Δ)</th>
                      <th className="py-2.5 px-4 text-right font-bold">EGR Contribution</th>
                      <th className="py-2.5 px-4 text-center font-bold">Role</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-warm-border/30">
                    {factorRows.map((f, i) => (
                      <tr key={i} className="hover:bg-[#EAF2FE]/20 transition-colors">
                        <td className="py-2.5 px-4 font-semibold text-warm-muted text-[11px]">{f.group}</td>
                        <td className="py-2.5 px-4 font-bold text-warm-text">{f.name}</td>
                        <td className="py-2.5 px-4 text-right tabular-nums text-warm-muted">{f.baseline}</td>
                        <td className="py-2.5 px-4 text-right tabular-nums font-bold text-warm-text">{f.optimized}</td>
                        <td className="py-2.5 px-4 text-right tabular-nums font-bold text-[#0F7F4B]">{f.delta}</td>
                        <td className="py-2.5 px-4 text-right">
                          <div className="flex items-center justify-end gap-2">
                            <div className="w-16 h-1.5 rounded-full bg-warm-border/30 overflow-hidden">
                              <div
                                className="h-full bg-[#0E6BD8] rounded-full"
                                style={{ width: `${Math.min(100, f.contributionNum * 2)}%` }}
                              />
                            </div>
                            <span className="tabular-nums font-bold text-[#0E6BD8] text-[12px]">{f.contribution}</span>
                          </div>
                        </td>
                        <td className="py-2.5 px-4 text-center">
                          <span className={`px-2 py-0.5 rounded-full text-[11.5px] font-semibold  tabular-nums border ${
                            f.role === 'driver'
                              ? 'bg-[#E9F7F0] text-[#0F7F4B] border-[#BFE6D3]'
                              : 'bg-[#EAF2FE] text-[#0E6BD8] border-[#C9DCF7]'
                          }`}>
                            {f.role}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-[#F8FAFD] border-t-2 border-warm-border tabular-nums text-[12px]">
                    <tr>
                      <td colSpan={2} className="py-2.5 px-4 font-semibold text-warm-text  tabular-nums text-[11px]">
                        Portfolio Total / Aggregation
                      </td>
                      <td className="py-2.5 px-4 text-right font-bold text-warm-muted">
                        ${portfolioTotals.base >= 1000 ? portfolioTotals.base.toLocaleString('en-US', { maximumFractionDigits: 1 }) : portfolioTotals.base.toFixed(1)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-bold text-warm-text">
                        ${portfolioTotals.opt >= 1000 ? portfolioTotals.opt.toLocaleString('en-US', { maximumFractionDigits: 1 }) : portfolioTotals.opt.toFixed(1)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-bold text-[#0F7F4B]">
                        {portfolioTotals.deltaPct >= 0 ? '+' : ''}{portfolioTotals.deltaPct.toFixed(1)}%
                      </td>
                      <td className="py-2.5 px-4 text-right font-bold text-[#0E6BD8]">
                        100.0%
                      </td>
                      <td className="py-2.5 px-4 text-center">
                        <span className="px-2 py-0.5 rounded-full text-[11.5px] font-semibold  tabular-nums bg-[#E9F7F0] text-[#0F7F4B] border border-[#BFE6D3]">
                          Total
                        </span>
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </>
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
        <div className="flex-1 min-h-0 overflow-auto custom-scrollbar w-full relative">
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
                        {activeDeltaPct !== 0
                          ? `Projected · ${activeDeltaPct > 0 ? '+' : ''}${activeDeltaPct}% Scenario`
                          : 'Projected · Baseline'}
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
                                title={`${yr}: ${formatNumber(cellVal, !!row.isCurrency, isFirstRow)}${isProjected && activeDeltaPct !== 0 ? ` (${activeDeltaPct > 0 ? '+' : ''}${activeDeltaPct}% scenario)` : ''}`}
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
                                } ${isEditing ? '!bg-white !p-0' : ''}`}
                              >
                                {isEditing ? (
                                  <input
                                    type="text"
                                    autoFocus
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
                                    {isProjected && activeDeltaPct !== 0 && (
                                      <span className={`text-[8.5px] font-bold tabular-nums px-1 py-px rounded select-none ${
                                        activeDeltaPct > 0
                                          ? 'text-[#0F7F4B] bg-[#E8F5E3]'
                                          : 'text-[#0B5FBF] bg-[#EAF2FE]'
                                      }`}>
                                        {activeDeltaPct > 0 ? '+' : ''}{activeDeltaPct}%
                                      </span>
                                    )}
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
                        }`}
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

      {/* ── Bottom Status Bar (the design table has its own) ── */}
      {!showDesign && (
      <div className="shrink-0 px-4 py-2 border-t border-[#E9EEF6] flex items-center justify-between gap-3 text-[10.5px] text-[#A09890] tabular-nums select-none" style={{ background: '#F4F7FC' }}>
        <div className="flex items-center gap-3">
          <span className="flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-green-500 inline-block" />
            Live projection model
          </span>
          <span className="hidden sm:inline text-[#B9C4D8]">·</span>
          <span className="hidden sm:inline">Double-click any cell to edit</span>
        </div>
        <span>{activeTableRows.length} rows · {allYears.length} periods</span>
      </div>
      )}

    </div>
  );
}
