import React, { useMemo, useState } from 'react';
import { Globe, FileSpreadsheet, Sparkles, CheckCircle2, Search, SlidersHorizontal, Lock, LockOpen } from 'lucide-react';
import type { WorkspaceTable, WorkspaceTableColumn } from '../../../types/api';
import {
  getVisibleColumns,
  isSeparatorRow,
  isWebBenchmarkRow,
  isFileDataRow,
  isScenarioMetaRow,
  categorizeColumn,
  formatTableCellValue,
} from '../../../lib/workspaceTableUtils';

interface CombinedSpreadsheetTableProps {
  table: WorkspaceTable;
  triggerToast?: (msg: string) => void;
  /** Configure step: row labels (Item values) the user may lock before optimization */
  lockableLabels?: Set<string>;
  lockedLabels?: Set<string>;
  onToggleLock?: (label: string) => void;
  lockDisabled?: boolean;
}

export default function CombinedSpreadsheetTable({
  table,
  triggerToast,
  lockableLabels,
  lockedLabels,
  onToggleLock,
  lockDisabled = false,
}: CombinedSpreadsheetTableProps) {
  const [searchFilter, setSearchFilter] = useState('');

  // 1. Column visibility: Show a column only if it's "item" OR has at least one non-separator row with a non-null value
  const visibleColumns = useMemo(() => {
    return getVisibleColumns(table.columns, table.rows);
  }, [table.columns, table.rows]);

  // Section summary statistics
  const stats = useMemo(() => {
    const rows = table.rows || [];
    const webRows = rows.filter(isWebBenchmarkRow);
    const fileRows = rows.filter(isFileDataRow);
    const metaRows = rows.filter(isScenarioMetaRow);
    const scenarioCols = visibleColumns.filter(c => c.id.startsWith('scenario_') || c.id.startsWith('target_'));
    const periodCols = visibleColumns.filter(c => c.id.startsWith('file_'));

    return {
      webCount: webRows.length,
      fileCount: fileRows.length,
      metaCount: metaRows.length,
      scenarioCount: scenarioCols.length,
      periodCount: periodCols.length,
      totalRows: rows.length,
    };
  }, [table.rows, visibleColumns]);

  // Filtered rows for instant in-table search
  const displayedRows = useMemo(() => {
    const rawRows = table.rows || [];
    if (!searchFilter.trim()) return rawRows;

    const query = searchFilter.toLowerCase().trim();
    // Keep separator rows if any row in their section matches, or filter rows that match item or cell values
    return rawRows.filter(row => {
      if (isSeparatorRow(row)) return true;
      if (row.item && String(row.item).toLowerCase().includes(query)) return true;
      return Object.entries(row).some(([key, val]) =>
        key !== 'id' && key !== '_type' && val !== null && val !== undefined && String(val).toLowerCase().includes(query)
      );
    });
  }, [table.rows, searchFilter]);

  const handleCellCopy = (val: any, label: string) => {
    if (val === undefined || val === null || val === '') return;
    navigator.clipboard?.writeText(String(val));
    if (triggerToast) triggerToast(`Copied ${label}: ${String(val)}`);
  };

  const renderColumnBadge = (col: WorkspaceTableColumn) => {
    const cat = categorizeColumn(col.id);
    switch (cat) {
      case 'web':
        return (
          <span className="inline-flex items-center gap-1 text-[9px] tabular-nums font-bold px-1.5 py-0.5 rounded bg-[#EBF3FF] text-[#2563EB] border border-[#BFDBFE]">
            <Globe className="h-2.5 w-2.5" />
            Web
          </span>
        );
      case 'file':
        return (
          <span className="inline-flex items-center gap-1 text-[9px] tabular-nums font-bold px-1.5 py-0.5 rounded bg-[#F1F4FA] text-[#4A5677] border border-[#DCE3F0]">
            <FileSpreadsheet className="h-2.5 w-2.5" />
            Period
          </span>
        );
      case 'scenario':
        return (
          <span className="inline-flex items-center gap-1 text-[9px] tabular-nums font-bold px-1.5 py-0.5 rounded bg-[#EAF2FE] text-[#0E6BD8] border border-[#C9DCF7]">
            <Sparkles className="h-2.5 w-2.5" />
            Scenario
          </span>
        );
      case 'forecast':
        return (
          <span className="inline-flex items-center gap-1 text-[9px] tabular-nums font-bold px-1.5 py-0.5 rounded bg-[#EEF1FB] text-[#172C8A] border border-[#C9D3E5]">
            Forecast
          </span>
        );
      default:
        return null;
    }
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col w-full bg-white">
      {/* ── Sub-toolbar / Legend ribbon ── */}
      <div className="shrink-0 px-4 py-2 border-b border-[#E9EEF6] bg-[#F8FAFD] flex items-center justify-between gap-3 flex-wrap text-[11px]">
        {/* Left: Summary badges */}
        <div className="flex items-center gap-2 flex-wrap">
          {stats.webCount > 0 && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#EBF3FF] text-[#1E40AF] font-medium border border-[#BFDBFE]">
              <Globe className="h-3 w-3 text-[#2563EB]" />
              <span className="font-semibold">{stats.webCount}</span> Web Benchmarks
            </span>
          )}
          {stats.fileCount > 0 && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#F1F4FA] text-[#4A5677] font-medium border border-[#DCE3F0]">
              <FileSpreadsheet className="h-3 w-3 text-[#0E6BD8]" />
              <span className="font-semibold">{stats.fileCount}</span> File Rows ({stats.periodCount} Periods)
            </span>
          )}
          {stats.scenarioCount > 0 && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#EAF2FE] text-[#0B5FBF] font-medium border border-[#C9DCF7]">
              <Sparkles className="h-3 w-3 text-[#0E6BD8]" />
              <span className="font-semibold">{stats.scenarioCount}</span> Active Scenario {stats.scenarioCount === 1 ? 'Column' : 'Columns'}
            </span>
          )}
          <span className="text-[10px] text-warm-muted tabular-nums ml-1">
            v{table.version || 1}
          </span>
        </div>

        {/* Right: Quick filter & helper */}
        <div className="flex items-center gap-2">
          <div className="relative flex items-center">
            <Search className="h-3 w-3 text-warm-muted absolute left-2.5 pointer-events-none" />
            <input
              type="text"
              placeholder="Filter items..."
              value={searchFilter}
              onChange={(e) => setSearchFilter(e.target.value)}
              className="h-7 pl-7 pr-2.5 text-[11px] rounded-md border border-[#DCE3F0] bg-white focus:outline-none focus:border-[#0E6BD8] text-warm-text placeholder:text-warm-muted/60 font-sans w-32 sm:w-44 transition-all"
            />
          </div>
          <span className="text-[10px] text-warm-muted/70 italic hidden lg:inline">
            Sticky header &amp; frozen first col
          </span>
        </div>
      </div>

      {/* ── Table Container ── */}
      <div className="flex-1 min-h-0 overflow-auto custom-scrollbar relative w-full select-text">
        <table className="w-full border-separate border-spacing-0 font-sans text-left">
          {/* ── Table Header (Sticky top) ── */}
          <thead className="sticky top-0 z-20 shadow-xs">
            <tr style={{ background: '#F8FAFD' }}>
              {visibleColumns.map((col, idx) => {
                const isItem = col.id === 'item';
                const cat = categorizeColumn(col.id);
                const isRightAlign = cat === 'file' || cat === 'scenario' || cat === 'forecast' || col.id === 'Value';

                return (
                  <th
                    key={col.id}
                    className={`py-2.5 px-3.5 border-b-2 text-[11px] font-bold tracking-tight whitespace-nowrap ${
                      isItem
                        ? 'sticky left-0 z-30 min-w-[240px] max-w-[320px] text-left border-r border-[#E9EEF6] border-b-[#0D1640]/20 text-[#0D1640]'
                        : cat === 'web'
                        ? `border-b-[#2563EB]/40 text-[#1E3A8A] ${isRightAlign ? 'text-right' : 'text-left'}`
                        : cat === 'scenario'
                        ? `border-b-[#0E6BD8] text-[#0B4FA0] bg-[#EEF4FD] ${isRightAlign ? 'text-right' : 'text-left'}`
                        : cat === 'forecast'
                        ? `border-b-[#172C8A] text-[#4C1D95] bg-[#F7F5FC] ${isRightAlign ? 'text-right' : 'text-left'}`
                        : `border-b-[#0D1640]/20 text-[#0D1640] ${isRightAlign ? 'text-right' : 'text-left'}`
                    }`}
                    style={{
                      background: isItem ? '#F8FAFD' : cat === 'scenario' ? '#EEF4FD' : cat === 'forecast' ? '#F7F5FC' : '#F8FAFD',
                      boxShadow: isItem ? '2px 0 4px -1px rgba(0,0,0,0.06)' : undefined,
                    }}
                  >
                    <div className={`flex items-center gap-1.5 ${isRightAlign && !isItem ? 'justify-end' : 'justify-start'}`}>
                      <span>{col.name || col.id}</span>
                      {renderColumnBadge(col)}
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>

          {/* ── Table Body ── */}
          <tbody className="text-[12px] divide-y divide-[#E9EEF6]/40">
            {displayedRows.map((row, rIdx) => {
              // ── 1. Separator row: Full-width sticky section header ──
              if (isSeparatorRow(row)) {
                const isWebSec = row.id.includes('web') || row.item?.toLowerCase().includes('web research');
                const isFileSec = row.id.includes('file') || row.item?.toLowerCase().includes('uploaded file');

                return (
                  <tr key={row.id} className="section-header">
                    <td
                      colSpan={visibleColumns.length}
                      className="sticky left-0 z-10 py-2.5 px-4 font-semibold text-[11.5px]   tabular-nums border-t-2 border-[#CBD5E0] border-b border-[#CBD5E0]/60 select-none"
                      style={{
                        background: isWebSec ? '#F0F4FF' : isFileSec ? '#F1F4FA' : '#EEF1FB',
                        color: isWebSec ? '#1E40AF' : isFileSec ? '#4A5677' : '#4338CA',
                      }}
                    >
                      <div className="flex items-center gap-2">
                        {isWebSec ? (
                          <Globe className="h-3.5 w-3.5 text-[#2563EB]" />
                        ) : isFileSec ? (
                          <FileSpreadsheet className="h-3.5 w-3.5 text-[#0E6BD8]" />
                        ) : (
                          <SlidersHorizontal className="h-3.5 w-3.5 text-[#172C8A]" />
                        )}
                        <span className="font-bold">{row.item}</span>
                      </div>
                    </td>
                  </tr>
                );
              }

              // ── 1b. Skeleton row: live-streaming placeholder ──
              if (row._type === 'skeleton') {
                return (
                  <tr key={row.id} className="animate-pulse">
                    <td colSpan={visibleColumns.length} className="py-2 px-4">
                      <div className="h-3.5 rounded bg-[#E9EEF6] w-48" />
                    </td>
                  </tr>
                );
              }

              // ── 2. Data Rows (Web benchmarks, File data rows, Scenario meta rows) ──
              const isWeb = isWebBenchmarkRow(row);
              const isFile = isFileDataRow(row);
              const isMeta = isScenarioMetaRow(row);
              const isEven = rIdx % 2 === 0;
              const rowLabel = String(row.item ?? '');
              const canLock = !!lockableLabels?.has(rowLabel);
              const isLocked = canLock && !!lockedLabels?.has(rowLabel);

              return (
                <tr
                  key={row.id}
                  className={`group transition-colors ${
                    isMeta
                      ? 'bg-[#F4F7FC] hover:bg-[#F4F7FC]'
                      : isEven
                      ? 'bg-white hover:bg-[#F4F8FE]'
                      : 'bg-[#F8FAFD] hover:bg-[#F4F8FE]'
                  }`}
                >
                  {/* Frozen first column ("Item") */}
                  <td
                    title={row.item}
                    className={`sticky left-0 z-10 py-2 px-4 text-[12px] leading-snug border-r border-[#E9EEF6] border-b border-[#F1F4FA] truncate max-w-[320px] ${
                      isMeta
                        ? 'font-bold text-[#0D1640] bg-[#F4F7FC] group-hover:bg-[#F4F7FC]'
                        : isEven
                        ? 'font-medium text-[#0D1640] bg-white group-hover:bg-[#F4F8FE]'
                        : 'font-medium text-[#0D1640] bg-[#F8FAFD] group-hover:bg-[#F4F8FE]'
                    }`}
                    style={{
                      boxShadow: '2px 0 4px -1px rgba(0,0,0,0.05)',
                      ...(isLocked ? { background: '#FFF7E8' } : {}),
                    }}
                  >
                    <div className="flex items-center gap-2">
                      {canLock && (
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); onToggleLock?.(rowLabel); }}
                          disabled={lockDisabled}
                          aria-pressed={isLocked}
                          title={isLocked
                            ? 'Locked — this value stays unchanged during optimization. Click to unlock.'
                            : 'Click to keep this value unchanged during optimization'}
                          className={`h-5 w-5 shrink-0 inline-flex items-center justify-center rounded-md border transition-all ${
                            isLocked
                              ? 'bg-[#FFEFD6] border-[#F5C77E] text-[#B45309] shadow-2xs'
                              : 'bg-white border-[#DCE3F0] text-[#B5ADA3] hover:text-[#0E6BD8] hover:border-[#C9DCF7]'
                          } ${lockDisabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
                        >
                          {isLocked ? <Lock className="h-3 w-3" /> : <LockOpen className="h-3 w-3" />}
                        </button>
                      )}
                      {isWeb && (
                        <span className="h-1.5 w-1.5 rounded-full bg-[#2563EB]/70 shrink-0" />
                      )}
                      {isFile && (
                        <span className="h-1.5 w-1.5 rounded-full bg-[#0E6BD8]/70 shrink-0" />
                      )}
                      {isMeta && (
                        <span className="h-1.5 w-1.5 rounded-full bg-[#172C8A]/70 shrink-0" />
                      )}
                      <span className="truncate">{row.item}</span>
                    </div>
                  </td>

                  {/* Dynamic value columns */}
                  {visibleColumns.slice(1).map(col => {
                    const rawVal = row[col.id];
                    const cat = categorizeColumn(col.id);
                    const formatted = formatTableCellValue(rawVal, col.id);
                    const isRightAlign = cat === 'file' || cat === 'scenario' || cat === 'forecast' || col.id === 'Value' || formatted.isNumber;

                    return (
                      <td
                        key={col.id}
                        onClick={() => handleCellCopy(rawVal, `${row.item} - ${col.name || col.id}`)}
                        title={`${col.name || col.id}: ${formatted.display}`}
                        className={`py-2 px-3.5 text-[12px] tabular-nums border-b border-[#F1F4FA] whitespace-nowrap transition-colors cursor-pointer ${
                          isRightAlign ? 'text-right' : 'text-left'
                        } ${isLocked && cat !== 'scenario' && cat !== 'forecast' ? 'bg-[#FFFBF2]' : ''} ${
                          cat === 'scenario'
                            ? 'font-semibold text-[#0B4FA0] bg-[#F8FAFD]/60 group-hover:bg-[#D6E6FB]/80'
                            : cat === 'forecast'
                            ? 'font-semibold text-[#172C8A] bg-[#FAF9FD]/60 group-hover:bg-[#EFEAF8]/80'
                            : isWeb && (col.id === 'Value' || col.id === 'source_name')
                            ? 'text-[#1E3A8A] font-medium'
                            : 'text-[#0D1640]'
                        } ${formatted.isMuted ? 'text-warm-muted/40 tabular-nums' : 'tabular-nums'}`}
                      >
                        {formatted.isBoolean ? (
                          <div className="flex items-center justify-end">
                            <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                              formatted.boolVal
                                ? 'bg-[#E9F7F0] text-[#0F7F4B] border-[#BFE6D3]'
                                : 'bg-[#FEF2F2] text-[#DC2626] border-[#FECACA]'
                            }`}>
                              {formatted.boolVal && <CheckCircle2 className="h-2.5 w-2.5" />}
                              {formatted.boolVal ? 'Converged ✓' : 'Incomplete'}
                            </span>
                          </div>
                        ) : col.id === 'web_source' && !formatted.isMuted ? (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10.5px] font-sans font-medium bg-[#EBF3FF] text-[#1E40AF] border border-[#BFDBFE]">
                            {formatted.display}
                          </span>
                        ) : col.id === 'Unit' && !formatted.isMuted ? (
                          <span className="text-[11px] font-sans font-semibold text-warm-muted">
                            {formatted.display}
                          </span>
                        ) : (
                          formatted.display
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* ── Table Footer Status Bar ── */}
      <div className="shrink-0 px-4 py-2 border-t border-[#E9EEF6] bg-[#F4F7FC] flex items-center justify-between gap-3 text-[10.5px] text-[#6F7A97] tabular-nums select-none">
        <div className="flex items-center gap-3">
          <span className="flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-green-500 inline-block" />
            Live Workspace Table
          </span>
          <span className="hidden sm:inline text-[#B9C4D8]">·</span>
          <span className="hidden sm:inline">Click any cell to copy value</span>
        </div>
        <span>
          {lockableLabels && lockableLabels.size > 0 && (
            <span className="text-[#B45309] mr-2">{lockedLabels?.size ?? 0} Locked ·</span>
          )}
          {displayedRows.length} Rows · {visibleColumns.length} Columns
        </span>
      </div>
    </div>
  );
}
