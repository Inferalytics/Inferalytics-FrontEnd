import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { isAxiosError } from 'axios';
import { CheckCircle2, Loader2, Lock, LockOpen, PencilLine, Table2, Upload } from 'lucide-react';
import api from '../../../api';
import { useStore } from '../../../store/useStore';
import WebValues from './WebValues';
import { useWebLookup } from '../../../lib/webLookup';
import { useUi } from '../../../store/useUi';
import { chooseData } from '../../../lib/links';
import { useWorkspaceProgress } from '../useWorkspaceProgress';
import { useCellFlash } from '../../../lib/motion';
import type { DatasetAction, DatasetDesign, DesignCellStatus } from '../../../types/api';
import { confidenceLevel } from '../../../lib/runInfo';
import {
  STATUS_CELL_CLASS, STATUS_SWATCH_BORDER,
  STATUS_LABEL,
  countByStatus,
  formatDesignValue,
  formulaLabel,
  groupDimensions,
  parseCellInput,
} from '../../../lib/datasetDesign';

/** Event LeftPanel listens for to send "Approve structure" / "Reopen" through the agent. */
export const DATASET_ACTION_EVENT = 'advisor-dataset-action';

const LEGEND: DesignCellStatus[] = ['estimated', 'interpolated', 'user', 'web', 'file', 'derived'];

interface DatasetDesignTableProps {
  design: DatasetDesign;
  batchId: string;
  triggerToast?: (msg: string) => void;
  /** Configure step: row names that can be locked. When set, the table is read-only apart from locks. */
  lockableLabels?: Set<string>;
  lockedLabels?: Set<string>;
  onToggleLock?: (label: string) => void;
  lockDisabled?: boolean;
}

export default function DatasetDesignTable({
  design,
  batchId,
  triggerToast,
  lockableLabels,
  lockedLabels,
  onToggleLock,
  lockDisabled = false,
}: DatasetDesignTableProps) {
  const { setDatasetDesign, loadDatasetDesign } = useStore();
  const configuring = lockableLabels !== undefined;
  const [editing, setEditing] = useState<{ dimension: string; period: string } | null>(null);
  // Mirrors `editing` so Enter followed by the input's blur saves only once
  const editingRef = useRef<{ dimension: string; period: string } | null>(null);
  const [editValue, setEditValue] = useState('');
  const [saving, setSaving] = useState(false);

  const groups = useMemo(() => groupDimensions(design), [design]);
  const counts = useMemo(() => countByStatus(design), [design]);
  const { scenarioCount } = useWorkspaceProgress();
  const changed = useMemo(() => new Set(design.last_changed), [design.last_changed]);
  const isDraft = design.status === 'draft';
  const isEmpty = design.periods.length === 0 || design.dimensions.length === 0;
  const periodWord = design.granularity === 'yearly' ? 'year' : 'quarter';

  // Cells whose value just changed flash once
  const flatCells = useMemo(() => {
    const out: Record<string, number> = {};
    for (const [dim, cells] of Object.entries(design.cells)) for (const [period, c] of Object.entries(cells ?? {})) if (c) out[`${dim}|${period}`] = c.value;
    return out;
  }, [design.cells]);
  const flash = useCellFlash(flatCells, batchId);

  // A link from another view (?row=Revenue) brings that row into view and marks it for a moment
  const [params, setParams] = useSearchParams();
  const wanted = params.get('row');
  const [spot, setSpot] = useState<string | null>(null);
  const bodyRef = useRef<HTMLTableSectionElement>(null);
  useEffect(() => {
    if (!wanted) return;
    const dim = design.dimensions.find(d => d.name === wanted);
    if (dim) {
      requestAnimationFrame(() => {
        setSpot(dim.id);
        bodyRef.current?.querySelector(`[data-row="${CSS.escape(dim.id)}"]`)?.scrollIntoView({ block: 'center' });
      });
    }
    setParams(p => { const n = new URLSearchParams(p); n.delete('row'); return n; }, { replace: true });
  }, [wanted, design.dimensions, setParams]);
  useEffect(() => {
    if (!spot) return;
    const t = setTimeout(() => setSpot(null), 2600);
    return () => clearTimeout(t);
  }, [spot]);

  // "Approving…" shows from the click until the advisor's turn ends or the status flips
  const busy = useUi(s => s.busy);
  const [asked, setAsked] = useState<DatasetAction['type'] | null>(null);
  const [wasBusy, setWasBusy] = useState(busy);
  if (busy !== wasBusy) { setWasBusy(busy); if (!busy) setAsked(null); }
  const approving = isDraft && asked === 'approve' && busy;
  const reopening = !isDraft && asked === 'reopen' && busy;

  const dispatchAction = (type: DatasetAction['type']) => {
    setAsked(type);
    window.dispatchEvent(new CustomEvent<DatasetAction>(DATASET_ACTION_EVENT, { detail: { type } }));
  };

  const handleSaveError = async (err: unknown) => {
    const response = isAxiosError(err) ? err.response : undefined;
    const detail = (response?.data as { detail?: unknown } | undefined)?.detail;
    if (response?.status === 409) {
      await loadDatasetDesign();
      triggerToast?.('The table changed while you were editing. It has been reloaded; please try again.');
    } else {
      triggerToast?.(typeof detail === 'string' ? detail : 'Could not save the change. Please try again.');
    }
  };

  const toggleOptimise = async (dimensionId: string, optimise: boolean) => {
    if (saving || configuring) return;
    setSaving(true);
    try {
      const saved = await api.patchDatasetDesignDimension(batchId, design.version, dimensionId, optimise);
      setDatasetDesign(saved);
      if (!isDraft) triggerToast?.('Table reopened for changes');
    } catch (err) {
      await handleSaveError(err);
    } finally {
      setSaving(false);
    }
  };

  const startEdit = (dimension: string, period: string, current: number | undefined) => {
    if (saving || configuring) return;
    editingRef.current = { dimension, period };
    setEditing({ dimension, period });
    setEditValue(current === undefined ? '' : String(current));
  };

  const cancelEdit = () => {
    editingRef.current = null;
    setEditing(null);
  };

  const commitEdit = async () => {
    const target = editingRef.current;
    if (!target) return;
    cancelEdit();
    const current = design.cells[target.dimension]?.[target.period];
    const value = parseCellInput(editValue);
    if (value === undefined) {
      triggerToast?.('Enter a number, or leave the cell empty to clear it');
      return;
    }
    if ((value === null && !current) || (current && value === current.value)) return;

    setSaving(true);
    try {
      const saved = await api.patchDatasetDesignCells(batchId, design.version, [
        { dimension: target.dimension, period: target.period, value },
      ]);
      setDatasetDesign(saved);
      if (!isDraft) triggerToast?.('Table reopened for changes');
    } catch (err) {
      await handleSaveError(err);
    } finally {
      setSaving(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') void commitEdit();
    if (e.key === 'Escape') cancelEdit();
  };

  const webOpen = useWebLookup(s => s.lookup?.batchId === batchId);
  const conflictHere = useUi(s => (s.fileConflict?.batchId === batchId ? s.fileConflict : null));
  const setFileConflict = useUi(s => s.setFileConflict);
  const takeFileValues = async () => {
    if (!conflictHere) return;
    setSaving(true);
    try {
      setDatasetDesign(await api.patchDatasetDesignCells(batchId, design.version, conflictHere.edits));
      setFileConflict(null);
      // the table is a draft again until it is approved with the new values
      useStore.setState({ configureStep: null, pipelinePhase: 'design' });
      triggerToast?.('The file\u2019s values are in the table. Approve it to continue.');
    } catch (err) {
      await handleSaveError(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <WebValues batchId={batchId} busy={busy || saving} />
      {conflictHere && (
        <div className="shrink-0 px-4 py-2.5 border-b border-[#F0D9B5] bg-[#FFFAF1] flex items-center gap-3 flex-wrap text-[13px]" role="status" data-testid="file-conflict">
          <span className="flex-1 min-w-[220px] text-ink">
            <b>{conflictHere.fileName}</b> has {conflictHere.edits.length === 1 ? 'a different value for 1 cell' : `different values for ${conflictHere.edits.length} cells`} you entered yourself. Yours were kept.
          </span>
          <button className="v-btn primary sm" onClick={() => void takeFileValues()} disabled={saving || busy} data-testid="use-file-values">Use the file{'\u2019'}s values</button>
          <button className="v-btn ghost sm" onClick={() => setFileConflict(null)}>Keep mine</button>
        </div>
      )}
      {/* ── Design bar (the Configure bar takes its place while configuring) ── */}
      {!configuring && (
      <div className="shrink-0 px-4 py-2.5 border-b border-[#C9DCF7] bg-[#F8FAFD] flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex items-center gap-1 text-[11.5px] tabular-nums   font-extrabold px-2 py-0.5 rounded-md border text-[#0E6BD8] bg-[#EAF2FE] border-[#C9DCF7]/80 shrink-0">
            <Table2 className="h-3 w-3" />
            {isDraft ? 'Draft' : 'Approved'} v{design.version}
          </span>
          <span className="text-[11.5px] text-warm-muted truncate">
            {isDraft
              ? 'Describe changes in the chat or double-click a cell. Estimates are placeholders until real data is loaded.'
              : scenarioCount > 0 ? 'Structure approved. Set a new goal in the conversation, or bring in newer data.' : 'Structure approved. Next, choose where the values come from.'}
          </span>
        </div>
        {isDraft ? (
          <button
            onClick={() => dispatchAction('approve')}
            disabled={isEmpty || saving || busy}
            title={isEmpty ? 'Add at least one row and one period first' : undefined}
            className="flex items-center gap-1.5 h-8 px-3.5 rounded-lg bg-[#0E6BD8] hover:bg-[#0B5FBF] text-white text-[11px] font-bold transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
          >
            {approving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
            {approving ? 'Approving…' : 'Approve structure'}
          </button>
        ) : (
          <div className="flex items-center gap-2 flex-wrap">
          {!configuring && (
            <button className={`v-btn sm ${scenarioCount > 0 ? 'sec' : 'primary'}`} onClick={chooseData} disabled={saving || busy || webOpen} title={webOpen ? 'Decide about the web values first' : undefined} data-testid="choose-data"><Upload />{scenarioCount > 0 ? 'Update data' : 'Choose data'}</button>
          )}
          <button
            onClick={() => dispatchAction('reopen')}
            disabled={busy}
            className="flex items-center gap-1.5 h-8 px-3 rounded-lg border border-[#DCE3F0] bg-white hover:bg-[#F8FAFD] text-warm-text text-[11px] font-semibold transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
          >
            {reopening ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PencilLine className="h-3.5 w-3.5 text-warm-muted" />}
            {reopening ? 'Opening…' : 'Edit structure'}
          </button>
          </div>
        )}
      </div>
      )}

      {/* ── Legend ── */}
      <div className="shrink-0 px-4 py-1.5 border-b border-[#E9EEF6] bg-white v-legend select-none">
        {LEGEND.map(status => (
          <span key={status}>
            <i className={STATUS_CELL_CLASS[status]} style={{ border: `1px solid ${STATUS_SWATCH_BORDER[status]}` }} />
            {STATUS_LABEL[status]}
          </span>
        ))}
        <span>
          <i className="bg-[#F8FAFD] shadow-[inset_3px_0_0_#0E6BD8]" style={{ border: '1px solid #DCE3F0' }} />
          Changed last turn
        </span>
      </div>

      {/* ── Table ── */}
      {isEmpty ? (
        <div className="flex-1 min-h-[300px] flex flex-col items-center justify-center p-8 text-center bg-[#F8FAFD]/40">
          <p className="text-sm font-semibold text-warm-text mb-1">The table is taking shape</p>
          <p className="text-[12px] text-warm-muted max-w-sm leading-relaxed">
            {design.periods.length === 0
              ? 'Tell the advisor which years (or quarters) to cover.'
              : 'Tell the advisor which metrics to track, for example revenue or store count.'}
          </p>
        </div>
      ) : (
        <div className="v-end flex-1 min-h-0 overflow-auto custom-scrollbar">
          <table className="w-full border-collapse text-[12px] tabular-nums">
            <thead className="sticky top-0 z-10">
              <tr className="bg-[#F8FAFD] border-b border-[#E9EEF6]">
                <th className="sticky left-0 z-20 bg-[#F8FAFD] text-left px-3 py-2 text-[11.5px] tabular-nums font-semibold   text-warm-muted min-w-[180px]">
                  Dimension
                </th>
                <th className="text-left px-2 py-2 text-[11.5px] tabular-nums font-semibold   text-warm-muted">
                  Unit
                </th>
                {design.periods.map(p => (
                  <th
                    key={p.key}
                    title={p.projected ? 'Projected period (not finished yet)' : undefined}
                    className={`text-right px-3 py-2 text-[10px] tabular-nums font-semibold whitespace-nowrap ${
                      p.projected ? 'text-[#0B5FBF]' : 'text-warm-muted'
                    }`}
                  >
                    {p.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody ref={bodyRef}>
              {groups.map(({ group, dimensions }) => (
                <React.Fragment key={group}>
                  <tr className="bg-[#F8FAFD]">
                    <td
                      colSpan={design.periods.length + 2}
                      className="sticky left-0 px-3 py-1 text-[11.5px] tabular-nums   text-warm-muted border-b border-[#E9EEF6]"
                    >
                      {group}
                    </td>
                  </tr>
                  {dimensions.map(dim => {
                    const rowCells = design.cells[dim.id] ?? {};
                    const isChanged = changed.has(dim.id);
                    const formula = formulaLabel(design, dim);
                    return (
                      <tr key={dim.id} data-row={dim.id} className={`border-b border-[#E9EEF6] ${isChanged ? 'bg-[#F8FAFD]' : ''} ${spot === dim.id ? 'v-spot' : ''}`}>
                        <td
                          className={`sticky left-0 z-[1] px-3 py-1.5 text-left ${
                            isChanged ? 'bg-[#F8FAFD] shadow-[inset_3px_0_0_#0E6BD8]' : 'bg-white'
                          }`}
                        >
                          <div className="flex items-center gap-1.5">
                            {configuring && lockableLabels?.has(dim.name) && (
                              <button
                                onClick={() => onToggleLock?.(dim.name)}
                                disabled={lockDisabled}
                                aria-pressed={lockedLabels?.has(dim.name) ?? false}
                                title={lockedLabels?.has(dim.name) ? 'Locked: this row will not change' : 'Lock this row so it does not change'}
                                className="p-0.5 rounded hover:bg-[#EAF2FE] cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                              >
                                {lockedLabels?.has(dim.name)
                                  ? <Lock className="h-3.5 w-3.5 text-[#B45309]" />
                                  : <LockOpen className="h-3.5 w-3.5 text-warm-muted/60" />}
                              </button>
                            )}
                            <span className="font-semibold text-warm-text">{dim.name}</span>
                            <button
                              onClick={() => void toggleOptimise(dim.id, !dim.optimise)}
                              disabled={configuring || saving}
                              title={dim.optimise
                                ? 'The optimiser grows this row. Click to keep it as context only.'
                                : 'Context only: the optimiser does not change this row. Click to optimise it.'}
                              className={`px-1.5 py-px rounded-full border text-[9.5px] tabular-nums whitespace-nowrap transition-colors cursor-pointer disabled:cursor-default ${
                                dim.optimise
                                  ? 'bg-[#EAF2FE] text-[#0B5FBF] border-[#C9DCF7]'
                                  : 'bg-white text-warm-muted border-dashed border-[#C9D3E5]'
                              }`}
                            >
                              {dim.optimise ? 'Optimised' : 'Not optimised'}
                            </button>
                          </div>
                          {formula && (
                            <span className="block text-[10px] tabular-nums text-warm-muted">= {formula}</span>
                          )}
                        </td>
                        <td className="px-2 py-1.5 text-[10.5px] tabular-nums text-warm-muted whitespace-nowrap">{dim.unit}</td>
                        {design.periods.map(p => {
                          const cell = rowCells[p.key];
                          const isEditing = editing?.dimension === dim.id && editing.period === p.key;
                          const editable = dim.kind === 'input' && !configuring;
                          const tip = cell
                            ? [STATUS_LABEL[cell.status], cell.status === 'web' && confidenceLevel(cell.confidence) && `${confidenceLevel(cell.confidence)} confidence`, cell.source_name, cell.source_url].filter(Boolean).join(' · ')
                            : editable ? 'Double-click to enter a value' : dim.kind === 'derived' ? 'Calculated when its inputs have values' : 'Empty';
                          return (
                            <td
                              key={p.key}
                              title={tip}
                              onDoubleClick={editable ? () => startEdit(dim.id, p.key, cell?.value) : undefined}
                              className={`px-3 py-1.5 text-right tabular-nums whitespace-nowrap ${
                                cell ? STATUS_CELL_CLASS[cell.status] : 'text-[#C9C3BB]'
                              } ${editable ? 'cursor-text' : ''} ${flash(`${dim.id}|${p.key}`)}`}
                            >
                              {isEditing ? (
                                <input
                                  autoFocus
                                  onFocus={e => e.target.select()}
                                  value={editValue}
                                  onChange={e => setEditValue(e.target.value)}
                                  onKeyDown={handleKeyDown}
                                  onBlur={() => void commitEdit()}
                                  aria-label={`${dim.name}, ${p.label}`}
                                  className="w-20 px-1 py-0.5 text-right text-[12px] tabular-nums text-warm-text bg-white border border-[#0E6BD8] rounded outline-none"
                                />
                              ) : cell ? (
                                <span className={cell.status === 'estimated' ? 'border-b border-dashed border-[#D9B98F]' : ''}>
                                  {formatDesignValue(cell.value)}
                                </span>
                              ) : (
                                '—'
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* ── Footer ── */}
      <div className="shrink-0 px-4 py-2 border-t border-[#E9EEF6] bg-[#F4F7FC] flex items-center justify-between gap-3 text-[10.5px] text-[#6F7A97] font-mono select-none">
        <span className="flex items-center gap-1.5">
          {saving ? (
            <Loader2 className="h-3 w-3 animate-spin text-[#0E6BD8]" />
          ) : (
            <span className={`h-1.5 w-1.5 rounded-full inline-block ${isDraft ? 'bg-[#0E6BD8]' : 'bg-green-500'}`} />
          )}
          {saving ? 'Saving…' : configuring ? 'Approved · data prepared' : isDraft ? 'Draft · nothing computed yet' : scenarioCount > 0 ? 'Approved · model built' : 'Approved · waiting for data'}
        </span>
        <span>
          {configuring && lockableLabels && lockableLabels.size > 0 && (
            <span className="text-[#B45309] mr-2">{lockedLabels?.size ?? 0} Locked ·</span>
          )}
          {design.dimensions.length} rows · {design.periods.length} {periodWord}{design.periods.length === 1 ? '' : 's'}
          {counts.estimated > 0 && ` · ${counts.estimated} estimated`}
          {counts.interpolated > 0 && ` · ${counts.interpolated} interpolated`}
          {counts.user > 0 && ` · ${counts.user} yours`}
        </span>
      </div>
    </div>
  );
}
