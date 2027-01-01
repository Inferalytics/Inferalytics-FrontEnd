import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { isAxiosError } from 'axios';
import { ArrowLeft, ArrowRight, CheckCircle2, ChevronDown, ChevronRight, Download, Loader2, Lock, LockOpen, PencilLine, Tags, TriangleAlert, Upload } from 'lucide-react';
import api from '../../../api';
import { useStore } from '../../../store/useStore';
import WebValues from './WebValues';
import { useWebLookup } from '../../../lib/webLookup';
import { useUi } from '../../../store/useUi';
import { chooseData } from '../../../lib/links';
import { useWorkspaceProgress } from '../useWorkspaceProgress';
import { useCellFlash } from '../../../lib/motion';
import type { DatasetAction, DatasetDesign, DesignCellEdit, DesignCellStatus, DesignDimension, DesignSummary } from '../../../types/api';
import { confidenceLevel } from '../../../lib/runInfo';
import { STATUS_CELL_CLASS, STATUS_LABEL, STATUS_SWATCH_BORDER, approvalProblem, formulaLabel, groupDimensions, parseCellInput, rowSource } from '../../../lib/datasetDesign';
import {
  MAX_EDITS_PER_SAVE, applyEdits, changedOnly, clearEdits, estimatedCells, inRange, inverseEdits, pasteEdits,
  rangeOf, rangeSize, rangeToTsv, rowFormatter, selectionStats, type CellPos,
  columnWidth, figureWidth, fitColumns, effects, fillEdits, inputSources, sourcesOf, stretch, type CellRange,
} from '../../../lib/sheet';
import { checkTable } from '../../../lib/sheetChecks';
import { loadView, saveView, yoyUnder, type SheetView } from '../../../lib/sheetView';
import { CheckCard, Trend, ViewMenu } from './SheetExtras';
import { CellNote, type Note } from './SheetParts';

/** Event LeftPanel listens for to send "Approve structure" / "Reopen" through the agent. */
export const DATASET_ACTION_EVENT = 'advisor-dataset-action';

/** Figures that replaced an estimate, tinted with Details on. Estimates stay plain so these stand out. */
const REAL: ('user' | 'file' | 'web')[] = ['user', 'file', 'web'];
const isReal = (s: DesignCellStatus) => s === 'user' || s === 'file' || s === 'web';

interface DatasetDesignTableProps {
  design: DatasetDesign;
  batchId: string;
  triggerToast?: (msg: string) => void;
  onExport?: () => void;
  /** Configure step: row names that can be locked. When set, the table is read-only apart from locks. */
  lockableLabels?: Set<string>;
  lockedLabels?: Set<string>;
  onToggleLock?: (label: string) => void;
  lockDisabled?: boolean;
}

const percent = rowFormatter([], '%');
const SUMMARY_TITLE: Record<DesignSummary['measure'], string> = {
  cagr: 'Compound annual growth over these periods',
  change: 'Change from the first to the last period, in %',
  average: 'Average over these periods',
  total: 'Total over these periods',
};
const cellId = (dimension: string, period: string) => `cell-${dimension}-${period}`;
const num = (v: number) => v.toLocaleString('en-US', { maximumFractionDigits: 2 });

/**
 * The table being designed, as a spreadsheet: click or use the arrow keys to move, type to replace,
 * copy and paste blocks to and from Excel. Only names, periods and figures show; the rest of what is
 * known about a cell is in the bar above the grid, or on every row with Details on.
 * A draft has two steps: the plain table, then the details, where its structure is approved.
 */
export default function DatasetDesignTable({
  design: saved,
  batchId,
  triggerToast,
  onExport,
  lockableLabels,
  lockedLabels,
  onToggleLock,
  lockDisabled = false,
}: DatasetDesignTableProps) {
  const { setDatasetDesign, loadDatasetDesign } = useStore();
  const configuring = lockableLabels !== undefined;

  // Edits show (and recalculate) at once; they leave this list when the server has saved them
  const [pending, setPending] = useState<DesignCellEdit[]>([]);
  const design = useMemo(() => applyEdits(saved, pending), [saved, pending]);
  const [working, setWorking] = useState(false);
  const saving = working || pending.length > 0;

  // While the table is a draft this is its second step
  const [details, setDetails] = useState(false);
  const [lastStatus, setLastStatus] = useState(saved.status);
  if (saved.status !== lastStatus) { setLastStatus(saved.status); setDetails(false); }
  const [view, setView] = useState<SheetView>(loadView);
  const changeView = (v: SheetView) => { setView(v); saveView(v); };
  // Columns around the periods. Building the table: growth on the right. With Details on: where each row comes
  // from beside its name, and optimising on the right
  // Summary columns (CAGR, change, average, total) come from the table itself, and show while building it
  const summaries = useMemo(() => (details ? [] : (design.summaries ?? []).filter(x => x.dimensions.length > 0)), [details, design.summaries]);
  const showTrend = view.trend && !details;
  const showOptimise = details && !configuring;
  // The approval step is for checking: figures are changed in the first step
  const reviewing = showOptimise && saved.status === 'draft';
  const outer = 1 + summaries.length + Number(showTrend) + Number(details) + Number(showOptimise);
  const [active, setActive] = useState<CellPos | null>(null);
  const [head, setHead] = useState<CellPos | null>(null);
  const [editing, setEditing] = useState<{ pos: CellPos; value: string } | null>(null);
  // Mirrors `editing` so Enter followed by the input's blur saves only once
  const editingRef = useRef<typeof editing>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  const groups = useMemo(() => groupDimensions(design), [design]);
  const titled = groups.length > 1 || (groups.length === 1 && groups[0].group !== 'General');
  // Groups folded away by the user, remembered per workspace
  const foldKey = `sheet-folded:${batchId}`;
  const [folded, setFolded] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem(foldKey) ?? '[]') as string[]; } catch { return []; } });
  const fold = (group: string, open = folded.includes(group)) => {
    const next = open ? folded.filter(g => g !== group) : [...folded, group];
    setFolded(next);
    try { localStorage.setItem(foldKey, JSON.stringify(next)); } catch { /* private window */ }
  };
  const isFolded = (group: string) => titled && folded.includes(group);
  // The rows in the order they are shown; selections and the keyboard count in these, so folded rows are skipped
  const rows = useMemo(() => groups.flatMap(g => (isFolded(g.group) ? [] : g.dimensions)), [groups, folded, titled]); // eslint-disable-line react-hooks/exhaustive-deps
  const rowIndex = useMemo(() => new Map(rows.map((d, i) => [d.id, i])), [rows]);
  const estimates = useMemo(() => estimatedCells(design), [design]);
  const inputs = useMemo(() => inputSources(design), [design]);
  const calculated = useMemo(() => design.dimensions.some(d => d.kind === 'derived' && design.periods.some(p => design.cells[d.id]?.[p.key] && !estimates.has(`${d.id}|${p.key}`))), [design, estimates]);
  const formats = useMemo(
    () => new Map(rows.map(d => [d.id, rowFormatter(Object.values(design.cells[d.id] ?? {}).map(c => c.value), d.unit, view.scale)])),
    [rows, design.cells, view.scale],
  );
  // Y/Y growth under each figure while building the table (the Details step is for checking sources)
  const yoys = useMemo(
    () => (view.yoy && !details ? new Map(rows.map(d => [d.id, yoyUnder(design, d)])) : null),
    [view.yoy, details, rows, design],
  );
  const showYoy = !!yoys && [...yoys.values()].some(m => m.size > 0);
  const { scenarioCount } = useWorkspaceProgress();
  const changed = useMemo(() => new Set(design.last_changed), [design.last_changed]);
  const isDraft = design.status === 'draft';
  const isEmpty = design.periods.length === 0 || design.dimensions.length === 0;
  const lastRow = rows.length - 1;
  const lastCol = design.periods.length - 1;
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
        if (isFolded(dim.group)) fold(dim.group, true);
        setSpot(dim.id);
        bodyRef.current?.querySelector(`[data-row="${CSS.escape(dim.id)}"]`)?.scrollIntoView({ block: 'center' });
      });
    }
    setParams(p => { const n = new URLSearchParams(p); n.delete('row'); return n; }, { replace: true });
    // runs once per link; unfolding reads the folds of that moment
  }, [wanted, design.dimensions, setParams]); // eslint-disable-line react-hooks/exhaustive-deps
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

  // Messages appear at the cell or row they are about, never in a corner of the screen
  const [note, setNote] = useState<Note | null>(null);
  const say = (text: string, at?: string) => setNote({ text, at: at ?? '[role=gridcell][data-active]' });
  const cellAt = (dimension: string, period: string) => `[id="${CSS.escape(cellId(dimension, period))}"]`;
  const rowAt = (dimension: string) => `tr[data-row="${CSS.escape(dimension)}"] .name`;
  const reopened = (at?: string) => { if (!isDraft) say('Back to draft. Approve it again when you are done.', at); };

  const handleSaveError = async (err: unknown, at?: string) => {
    const response = isAxiosError(err) ? err.response : undefined;
    const detail = (response?.data as { detail?: unknown } | undefined)?.detail;
    if (response?.status === 409) {
      await loadDatasetDesign();
      say('The table changed meanwhile, so this was not saved. Please try again.', at);
    } else {
      say(typeof detail === 'string' ? detail.replace(/^Operation \d+ \(\w+\): /, '') : 'Not saved. Please try again.', at);
    }
  };

  const savedDesign = () => useStore.getState().perBatchDatasetDesigns[batchId] ?? saved;

  // Optimise switches flip at once and are saved one after the other, so several can be clicked quickly
  const [flips, setFlips] = useState<string[]>([]);
  const flipQueue = useRef<{ id: string; optimise: boolean }[]>([]);
  const toggleOptimise = async (dim: DesignDimension) => {
    if (configuring || busy || pending.length > 0 || flips.includes(dim.id)) return;
    setFlips(f => [...f, dim.id]);
    flipQueue.current.push({ id: dim.id, optimise: !dim.optimise });
    if (flipQueue.current.length > 1) return;
    setWorking(true);
    while (flipQueue.current.length > 0) {
      const { id, optimise } = flipQueue.current[0];
      try {
        setDatasetDesign(await api.patchDatasetDesignDimension(batchId, savedDesign().version, id, optimise));
        reopened(rowAt(id));
        flipQueue.current.shift();
        setFlips(f => f.filter(x => x !== id));
      } catch (err) {
        flipQueue.current = [];
        setFlips([]);
        await handleSaveError(err, rowAt(id));
      }
    }
    setWorking(false);
  };

  // In the approval step a click anywhere on a row flips its switch
  const clickRow = (e: React.MouseEvent, dim: DesignDimension) => {
    if (reviewing && !(e.target as HTMLElement).closest('button')) void toggleOptimise(dim);
  };

  // ── Saving: one request at a time, in the order the edits were made, while the user keeps typing ──
  const queue = useRef<DesignCellEdit[][]>([]);
  const draining = useRef(false);
  // Undo works on this user's own edits, so it is forgotten once something else changes the table
  const history = useRef<{ undo: DesignCellEdit[][]; redo: DesignCellEdit[][]; version: number }>({ undo: [], redo: [], version: -1 });

  const drain = async () => {
    if (draining.current) return;
    draining.current = true;
    while (queue.current.length > 0) {
      const edits = queue.current.shift()!;
      try {
        const next = await api.patchDatasetDesignCells(batchId, savedDesign().version, edits);
        history.current.version = next.version;
        if (useStore.getState().activeBatchId === batchId) setDatasetDesign(next);
        else useStore.setState(s => ({ perBatchDatasetDesigns: { ...s.perBatchDatasetDesigns, [batchId]: next } }));
        setPending(p => p.slice(edits.length));
      } catch (err) {
        queue.current = [];
        history.current = { undo: [], redo: [], version: -1 };
        await handleSaveError(err, cellAt(edits[0].dimension, edits[0].period));
        setPending([]);
      }
    }
    draining.current = false;
  };

  const save = (edits: DesignCellEdit[], from: 'user' | 'undo' | 'redo' = 'user') => {
    if (edits.length === 0 || configuring || reviewing || working) return;
    const h = history.current;
    if (!draining.current && h.version !== savedDesign().version) { h.undo = []; h.redo = []; h.version = savedDesign().version; }
    (from === 'undo' ? h.redo : h.undo).push(inverseEdits(design, edits));
    if (from === 'user') h.redo = [];
    if (pending.length === 0) reopened(cellAt(edits[0].dimension, edits[0].period));
    for (let i = 0; i < edits.length; i += MAX_EDITS_PER_SAVE) queue.current.push(edits.slice(i, i + MAX_EDITS_PER_SAVE));
    setPending(p => [...p, ...edits]);
    showEffects(effects(design, applyEdits(design, edits)));
    if (!draining.current) void drain();
  };

  // What an edit did to the calculated figures, shown on them for a moment
  const [moved, setMoved] = useState<Map<string, string>>(new Map());
  const movedTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(movedTimer.current), []);
  const showEffects = (m: Map<string, string>) => {
    clearTimeout(movedTimer.current);
    setMoved(m);
    movedTimer.current = setTimeout(() => setMoved(new Map()), 2600);
  };

  const undo = (which: 'undo' | 'redo') => {
    const h = history.current;
    if (!draining.current && h.version !== savedDesign().version) return;
    const edits = h[which].pop();
    if (edits) save(changedOnly(design, edits), which);
  };

  const focusGrid = () => requestAnimationFrame(() => gridRef.current?.focus({ preventScroll: true }));

  // ── Things worth checking ──
  const ignoredKey = `sheet-ignored:${batchId}`;
  const [ignored, setIgnored] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem(ignoredKey) ?? '[]') as string[]; } catch { return []; } });
  const checks = useMemo(() => checkTable(design).filter(c => !ignored.includes(c.id)), [design, ignored]);
  const [openCheck, setOpenCheck] = useState<string | null>(null);
  const shownCheck = checks.find(c => c.id === openCheck);
  const ignoreCheck = (id: string) => {
    const next = [...ignored, id];
    setIgnored(next);
    try { localStorage.setItem(ignoredKey, JSON.stringify(next)); } catch { /* private window */ }
  };
  const goToCheck = () => {
    const c = checks[(checks.findIndex(x => x.id === openCheck) + 1) % checks.length];
    if (!c) return;
    const hidden = design.dimensions.find(d => d.id === c.dim && isFolded(d.group));
    if (hidden) { fold(hidden.group, true); return; }
    const to = { r: rowIndex.get(c.dim) ?? 0, c: Math.max(0, design.periods.findIndex(p => p.key === c.period)) };
    setActive(to);
    setHead(null);
    document.getElementById(cellId(c.dim, design.periods[to.c].key))?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    setOpenCheck(c.id);
  };

  // ── Selection ──
  const clamp = (p: CellPos): CellPos => ({ r: Math.min(Math.max(p.r, 0), lastRow), c: Math.min(Math.max(p.c, 0), lastCol) });
  // rows and periods can go away while selected (the advisor edits the same table)
  const at = active && !isEmpty && !reviewing ? clamp(active) : null;
  const range = at ? rangeOf(at, head ? clamp(head) : at) : null;
  const atDim = at ? rows[at.r] : undefined;
  const atPeriod = at ? design.periods[at.c] : undefined;
  const atCell = atDim && atPeriod ? design.cells[atDim.id]?.[atPeriod.key] : undefined;

  const reveal = (p: CellPos) => requestAnimationFrame(() =>
    document.getElementById(cellId(rows[p.r].id, design.periods[p.c].key))?.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
  const select = (to: CellPos, extend = false) => {
    const p = clamp(to);
    if (!extend || !at) setActive(p);
    setHead(extend ? p : null);
    reveal(p);
  };
  const selectBlock = (a: CellPos, b: CellPos) => { finishEdit(); gridRef.current?.focus({ preventScroll: true }); setActive(a); setHead(b); };

  // ── Dragging the corner of the selection to fill ──
  const [filling, setFilling] = useState<CellRange | null>(null);
  const fillRef = useRef<{ from: CellRange; to: CellRange | null } | null>(null);
  const startFill = (from: CellRange) => {
    fillRef.current = { from, to: null };
    window.addEventListener('mouseup', () => {
      const f = fillRef.current;
      fillRef.current = null;
      setFilling(null);
      if (!f?.to) return;
      save(fillEdits(design, rows, f.from, f.to));
      setActive({ r: f.to.r0, c: f.to.c0 });
      setHead({ r: f.to.r1, c: f.to.c1 });
    }, { once: true });
  };
  const pullFill = (to: CellPos) => {
    if (!fillRef.current) return;
    fillRef.current.to = stretch(fillRef.current.from, to);
    setFilling(fillRef.current.to);
  };

  // Marks the column under the pointer. Set on the page directly: redrawing every cell on each move would lag
  const hoverColumn = (c: string | null) => {
    const grid = gridRef.current;
    if (!grid || grid.dataset.hover === (c ?? '')) return;
    grid.dataset.hover = c ?? '';
    grid.querySelectorAll('[data-hc]').forEach(el => el.removeAttribute('data-hc'));
    if (c !== null) grid.querySelectorAll(`col[data-c="${c}"], th[data-c="${c}"]`).forEach(el => el.setAttribute('data-hc', ''));
  };

  // ── Editing a cell ──
  const setEdit = (e: typeof editing) => { editingRef.current = e; setEditing(e); };
  const startEdit = (pos: CellPos, typed?: string) => {
    if (configuring || reviewing || working) return;
    const dim = rows[pos.r];
    if (dim.kind === 'derived') {
      setActive(pos);
      setHead(null);
      say(`Calculated: ${formulaLabel(design, dim)}`, cellAt(dim.id, design.periods[pos.c].key));
      return;
    }
    setActive(pos);
    setHead(null);
    setEdit({ pos, value: typed ?? String(design.cells[dim.id]?.[design.periods[pos.c].key]?.value ?? '') });
  };
  /** Saves what was typed. With `stay`, text that is not a number stays open to be corrected (returns false). */
  const finishEdit = (stay = false): boolean => {
    const e = editingRef.current;
    if (!e) return true;
    const value = parseCellInput(e.value);
    const dim = rows[e.pos.r], period = design.periods[e.pos.c];
    const invalid = value === undefined && !!dim && !!period;
    if (invalid) say('Numbers only', cellAt(dim.id, period.key));
    if (invalid && stay) return false;
    setEdit(null);
    if (value !== undefined && dim && period) save(changedOnly(design, [{ dimension: dim.id, period: period.key, value }]));
    return true;
  };

  const onEditKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    e.stopPropagation();
    if (e.nativeEvent.isComposing || !editing) return;
    const { r, c } = editing.pos;
    const move = e.key === 'Enter' ? { r: r + (e.shiftKey ? -1 : 1), c } : e.key === 'Tab' ? { r, c: c + (e.shiftKey ? -1 : 1) } : null;
    if (!move && e.key !== 'Escape') return;
    e.preventDefault();
    if (move) { if (!finishEdit(true)) return; select(move); } else setEdit(null);
    gridRef.current?.focus({ preventScroll: true });
  };

  const onGridKey = (e: React.KeyboardEvent) => {
    if (e.target !== e.currentTarget || !at || !range) return;
    const mod = e.metaKey || e.ctrlKey;
    const from = e.shiftKey && head ? clamp(head) : at;
    const go = (r: number, c: number, extend = e.shiftKey) => { e.preventDefault(); select({ r, c }, extend); };
    switch (e.key) {
      case 'ArrowUp': return go(mod ? 0 : from.r - 1, from.c);
      case 'ArrowDown': return go(mod ? lastRow : from.r + 1, from.c);
      case 'ArrowLeft': return go(from.r, mod ? 0 : from.c - 1);
      case 'ArrowRight': return go(from.r, mod ? lastCol : from.c + 1);
      case 'Home': return go(mod ? 0 : from.r, 0);
      case 'End': return go(mod ? lastRow : from.r, lastCol);
      case 'Tab': {
        // leaves the grid at either end, so the keyboard is never trapped
        const next = at.c + (e.shiftKey ? -1 : 1);
        if (next >= 0 && next <= lastCol) go(at.r, next, false);
        return;
      }
      case 'Enter':
        e.preventDefault();
        if (configuring || atDim?.kind === 'derived') select({ r: at.r + 1, c: at.c }); else startEdit(at);
        return;
      case 'F2': e.preventDefault(); startEdit(at); return;
      case 'Delete':
      case 'Backspace': e.preventDefault(); save(clearEdits(design, rows, range)); return;
      case 'Escape': if (head) { e.stopPropagation(); setHead(null); } return;
    }
    const key = e.key.toLowerCase();
    if (mod && key === 'a') { e.preventDefault(); setActive({ r: 0, c: 0 }); setHead({ r: lastRow, c: lastCol }); }
    else if (mod && key === 'z') { e.preventDefault(); undo(e.shiftKey ? 'redo' : 'undo'); }
    else if (mod && key === 'y') { e.preventDefault(); undo('redo'); }
    else if (!mod && !e.altKey && /^[-=0-9.($\u20ac\u00a3]$/.test(e.key)) { e.preventDefault(); startEdit(at, e.key); }
  };

  const onCopy = (e: React.ClipboardEvent) => {
    if (e.target !== gridRef.current || !range) return;
    e.preventDefault();
    e.clipboardData.setData('text/plain', rangeToTsv(design, rows, range));
  };
  const onPaste = (e: React.ClipboardEvent) => {
    if (e.target !== gridRef.current || !range || configuring) return;
    e.preventDefault();
    const { edits, skipped } = pasteEdits(e.clipboardData.getData('text/plain'), design, rows, range);
    save(edits);
    if (skipped > 0) say(`${skipped} ${skipped === 1 ? 'cell' : 'cells'} skipped: text, calculated, or outside the table`);
  };

  const webOpen = useWebLookup(s => s.lookup?.batchId === batchId);
  const conflictHere = useUi(s => (s.fileConflict?.batchId === batchId ? s.fileConflict : null));
  const setFileConflict = useUi(s => s.setFileConflict);
  const takeFileValues = async () => {
    if (!conflictHere || saving) return;
    setWorking(true);
    try {
      setDatasetDesign(await api.patchDatasetDesignCells(batchId, design.version, conflictHere.edits));
      setFileConflict(null);
      // the table is a draft again until it is approved with the new values
      useStore.setState({ configureStep: null, pipelinePhase: 'design' });
      triggerToast?.('The file\u2019s values are in the table. Approve it to continue.');
    } catch (err) {
      await handleSaveError(err);
    } finally {
      setWorking(false);
    }
  };

  // Labels over the periods ("Actuals" over 2020–2023), as runs of columns; gaps get an empty run
  const labels = useMemo(() => {
    const keys = design.periods.map(p => p.key);
    const marks = (design.period_groups ?? [])
      .map(g => ({ label: g.label, a: keys.indexOf(g.start), b: keys.indexOf(g.end) }))
      .filter(g => g.a >= 0 && g.b >= g.a)
      .sort((x, y) => x.a - y.a);
    if (marks.length === 0) return [];
    const out: { at: number; span: number; label: string }[] = [];
    let c = 0;
    for (const m of marks) {
      if (m.a < c) continue;
      if (m.a > c) out.push({ at: c, span: m.a - c, label: '' });
      out.push({ at: m.a, span: m.b - m.a + 1, label: m.label });
      c = m.b + 1;
    }
    if (c < keys.length) out.push({ at: c, span: keys.length - c, label: '' });
    return out;
  }, [design.periods, design.period_groups]);

  // A summary is grey when a figure it is worked out from is an estimate
  const summaryFromEstimates = (x: DesignSummary, dim: string) => {
    const keys = design.periods.map(p => p.key);
    return keys.slice(keys.indexOf(x.start), keys.indexOf(x.end) + 1).some(k => estimates.has(`${dim}|${k}`));
  };

  const widest = useMemo(
    () => Math.max(0, ...rows.flatMap(d => Object.values(design.cells[d.id] ?? {}).map(c => figureWidth(formats.get(d.id)!(c.value))))),
    [rows, design.cells, formats],
  );

  // The columns share the width of the sheet, so a table with few periods does not leave half of it empty
  const [room, setRoom] = useState(0);
  const hasPeriods = design.periods.length > 0;
  useEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    const size = new ResizeObserver(() => setRoom(grid.clientWidth));
    size.observe(grid);
    return () => size.disconnect();
  }, [hasPeriods]);
  const widths = useMemo(() => {
    const figure = columnWidth(widest);
    const fit = fitColumns(room - 36, [
      room > 0 && room < 640 ? { min: 150, max: 150 } : { min: 216, max: 300 },
      ...(details ? [{ min: 200, max: 340, flex: true }] : []),
      ...design.periods.map(() => ({ min: figure, max: Math.max(figure, 150), flex: !details })),
      ...summaries.map(x => ({ min: Math.max(84, Math.ceil(x.label.length * 7.6) + 26), max: 170 })),
      ...(showTrend ? [{ min: 88, max: 280 }] : []),
      ...(showOptimise ? [{ min: 92, max: 110 }] : []),
    ]);
    const first = details ? 2 : 1;
    return { name: fit[0], source: details ? fit[1] : 0, periods: fit.slice(first, design.periods.length + first), outer: fit.slice(design.periods.length + first) };
  }, [room, widest, design.periods, details, summaries, showTrend, showOptimise]);
  // The source column stays beside the name while the periods scroll, unless that leaves too little room for them
  const keepSource = details && room >= 760;
  const problem = details && isDraft && !isEmpty ? approvalProblem(design) : null;
  const optimised = design.dimensions.filter(d => d.optimise).length;

  const stats = range && rangeSize(range) > 1 ? selectionStats(design, rows, range) : null;
  const atFormula = atDim ? formulaLabel(design, atDim) : null;
  const sources = useMemo(() => (atDim && at ? sourcesOf(design, atDim, at.c) : new Set<string>()), [design, atDim, at?.c]); // eslint-disable-line react-hooks/exhaustive-deps
  const atConfidence = atCell?.status === 'web' ? confidenceLevel(atCell.confidence) : null;
  const firstProjected = design.periods.findIndex(p => p.projected);
  const divider = (c: number) => (c === firstProjected && c > 0 ? 'border-l border-l-[#B8B8B8]' : '');

  return (
    <div className="v-ds flex-1 min-h-0 min-w-0 flex flex-col">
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
      {/* ── Toolbar (the Configure bar takes its place while configuring) ── */}
      <div className="shrink-0 min-h-11 pl-4 pr-2 py-1.5 flex items-center justify-between gap-x-3 gap-y-1.5 flex-wrap">
        <span className="flex items-center gap-2 text-[13px] min-w-0" data-testid="sheet-status">
          {isDraft && !configuring ? (
            <span className="v-steps" role="group" aria-label="Steps">
              <button aria-current={details ? undefined : 'step'} onClick={() => setDetails(false)} data-testid="step-table"><i>1</i>Table</button>
              <ChevronRight aria-hidden="true" />
              <button aria-current={details ? 'step' : undefined} onClick={() => setDetails(true)} disabled={isEmpty} data-testid="step-details"><i>2</i>Details and approve</button>
            </span>
          ) : <b className="font-semibold text-ink">{isDraft ? 'Draft' : 'Approved'}</b>}
          {problem
            ? <span className="text-[#B34700]" role="status" data-testid="approval-problem">{problem}</span>
            : details && isDraft && !configuring
              ? <span className="text-ink-muted">{optimised === 1 ? '1 row' : `${optimised} rows`} will be optimised</span>
              : inputs.total > 0 && inputs.user + inputs.file + inputs.web === 0
                ? <span className="text-ink-muted" data-testid="estimates-note">Conceptual workbook — values are estimates</span>
                : <span className="flex items-center gap-3" data-testid="colour-key">
                  {inputs.user + inputs.file + inputs.web > 0 && <span className="given">Blue: real data</span>}
                  {calculated && <span className="text-ink">Black: calculated</span>}
                  {estimates.size > 0 && <span className="guess">Grey: estimates</span>}
                </span>}
          {!configuring && checks.length > 0 && (
            <button className="v-checks" onClick={goToCheck} title="Show what looks wrong" data-testid="sheet-checks"><TriangleAlert />{checks.length} to check</button>
          )}
        </span>
        <div className="flex items-center gap-1 flex-wrap">
          {(!isDraft || configuring) && <button className={`v-btn ghost sm ${details ? '!bg-tint !text-btn' : ''}`} onClick={() => setDetails(!details)} aria-pressed={details} title="Show where each figure comes from" data-testid="sheet-details"><Tags />Details</button>}
          {!isEmpty && !details && <ViewMenu view={view} onChange={changeView} />}
          {onExport && !(details && isDraft) && <button className="v-btn ghost sm" onClick={onExport} title="Download CSV" data-testid="export-csv"><Download />Export</button>}
          {!configuring && (isDraft ? (details ? (
            <>
              <button className="v-btn ghost sm" onClick={() => setDetails(false)} disabled={approving} data-testid="step-back"><ArrowLeft />Back</button>
              <button className="v-btn primary sm ml-1" onClick={() => dispatchAction('approve')} disabled={isEmpty || !!problem || saving || busy} title={problem ?? undefined} data-testid="approve-structure">
                {approving ? <Loader2 className="animate-spin" /> : <CheckCircle2 />}{approving ? 'Approving…' : 'Approve structure'}
              </button>
            </>
          ) : (
            <button className="v-btn primary sm ml-1" onClick={() => setDetails(true)} disabled={isEmpty} title={isEmpty ? 'Add at least one row and one period first' : 'Check where the figures come from, then approve'} data-testid="step-next">Next<ArrowRight /></button>
          )
          ) : (
            <>
              <button className="v-btn ghost sm" onClick={() => dispatchAction('reopen')} disabled={busy || saving}>
                {reopening ? <Loader2 className="animate-spin" /> : <PencilLine />}{reopening ? 'Opening…' : 'Edit structure'}
              </button>
              <button className={`v-btn sm ml-1 ${scenarioCount > 0 ? 'sec' : 'primary'}`} onClick={chooseData} disabled={saving || busy || webOpen} title={webOpen ? 'Decide about the web values first' : undefined} data-testid="choose-data"><Upload />{scenarioCount > 0 ? 'Update data' : 'Choose data'}</button>
            </>
          ))}
        </div>
      </div>

      {design.periods.length === 0 ? (
        <div className="flex-1 min-h-[300px] flex flex-col items-center justify-center p-8 text-center border-t border-line2">
          <p className="text-[15px] font-semibold text-ink mb-1">The table is taking shape</p>
          <p className="text-[13px] text-ink-muted max-w-sm leading-relaxed">
            Tell the advisor which years (or quarters) to cover.
          </p>
        </div>
      ) : (
        <>
          {/* ── Formula bar: everything known about the selected cell ── */}
          {reviewing ? <div className="shrink-0 border-t border-line" /> : (
          <div className="shrink-0 h-8 flex items-stretch border-y border-line text-[12.5px]" data-testid="formula-bar">
            <div style={{ width: widths.name + 36 }} className="shrink-0 px-4 flex items-center border-r border-line text-ink-muted min-w-0">
              <span className="truncate">
                {range && rangeSize(range) > 1 ? `${range.r1 - range.r0 + 1} × ${range.c1 - range.c0 + 1} selected` : atDim && atPeriod ? `${atDim.name}, ${atPeriod.label}` : ''}
              </span>
            </div>
            <button
              type="button"
              tabIndex={-1}
              className="flex-1 min-w-0 px-3 text-left truncate text-ink cursor-text tabular-nums"
              onClick={() => { if (at) startEdit(at); }}
            >
              <i className="font-serif text-faint mr-2.5" aria-hidden="true">fx</i>
              {atFormula ? `= ${atFormula}` : editing ? editing.value : atCell ? String(atCell.value) : ''}
              {atDim?.unit && <span className="text-faint ml-1.5">{atDim.unit}</span>}
            </button>
            {atCell && atCell.status !== 'derived' && (
              <span className="hidden md:flex items-center px-3 text-faint min-w-0 max-w-[45%]">
                <span className="truncate">
                  {[STATUS_LABEL[atCell.status], atConfidence && `${atConfidence} confidence`].filter(Boolean).join(' · ')}
                  {(atCell.source_name || atCell.source_url) && ' · '}
                  {atCell.source_url && /^https?:\/\//i.test(atCell.source_url)
                    ? <a className="text-btn hover:underline" href={atCell.source_url} target="_blank" rel="noopener noreferrer">{atCell.source_name || atCell.source_url}</a>
                    : atCell.source_name}
                </span>
              </span>
            )}
          </div>
          )}

          {/* ── Grid ── */}
          <div
            ref={gridRef}
            role="grid"
            tabIndex={0}
            aria-label="Your table"
            aria-rowcount={rows.length}
            aria-colcount={design.periods.length}
            aria-readonly={configuring || reviewing}
            aria-multiselectable="true"
            aria-activedescendant={atDim && atPeriod ? cellId(atDim.id, atPeriod.key) : undefined}
            onKeyDown={onGridKey}
            onCopy={onCopy}
            onPaste={onPaste}
            onFocus={e => { if (e.target === e.currentTarget) setActive(a => a ?? { r: 0, c: 0 }); }}
            onMouseOver={e => hoverColumn((e.target as HTMLElement).closest<HTMLElement>('[data-c]')?.dataset.c ?? null)}
            onMouseLeave={() => hoverColumn(null)}
            className="v-end group/grid flex-1 min-h-0 overflow-auto custom-scrollbar outline-none select-none"
            data-testid="sheet-grid"
          >
            <table role="presentation" className={`v-xl ${showYoy ? 'yy' : ''}`} style={{ '--name': `${widths.name + 36}px`, '--kept': `${widths.name + 36 + (keepSource ? widths.source : 0)}px` } as React.CSSProperties}>
              <colgroup>
                <col className="w-9" />
                <col style={{ width: widths.name }} />
                {details && <col style={{ width: widths.source }} />}
                {design.periods.map((p, c) => <col key={p.key} data-c={c} style={{ width: widths.periods[c] }} />)}
                {widths.outer.map((w, i) => <col key={i} style={{ width: w }} />)}
                <col />
              </colgroup>
              <thead className={labels.length ? 'two' : undefined}>
                {labels.length > 0 && (
                  <tr className="pg" data-testid="period-groups">
                    <th className="n" aria-hidden="true" />
                    <th className="name" />
                    {details && <th className={`from ${keepSource ? 'kept' : ''}`} />}
                    {labels.map(l => <th key={`${l.at}`} colSpan={l.span} className={l.label ? 'lab' : ''} title={l.label || undefined}>{l.label && <span>{l.label}</span>}</th>)}
                    <th colSpan={outer} />
                  </tr>
                )}
                <tr role="row">
                  <th className="n" aria-hidden="true" />
                  <th className="name" />
                  {details && <th className={`from ${keepSource ? 'kept' : ''}`}>Where it comes from</th>}
                  {design.periods.map((p, c) => (
                    <th
                      key={p.key}
                      role="columnheader"
                      data-c={c}
                      title={p.projected ? 'Projected: this period has not finished yet' : undefined}
                      onMouseDown={e => { if (e.button !== 0 || isEmpty || reviewing) return; e.preventDefault(); selectBlock({ r: 0, c }, { r: lastRow, c }); }}
                      className={`${divider(c)} ${range && c >= range.c0 && c <= range.c1 ? 'on' : ''}`}
                    >
                      {p.label}
                    </th>
                  ))}
                  {summaries.map((x, i) => <th key={x.id} className={`out sum ${i === 0 ? 'first' : ''}`} title={SUMMARY_TITLE[x.measure]} data-testid="summary-head">{x.label}</th>)}
                  {showTrend && <th className={`out ${summaries.length ? '' : 'first'}`}>Trend</th>}
                  {showOptimise && <th className="out opth pin" title="The optimiser may change these rows to reach your goal">Optimise</th>}
                  <th aria-hidden="true" />
                </tr>
              </thead>
              <tbody ref={bodyRef}>
                {groups.map(({ group, dimensions }) => (
                  <React.Fragment key={group}>
                    {titled && (
                      <tr className="g group/row">
                        <td className="n" />
                        <td className="name">
                          <button className="fold" onClick={() => fold(group)} aria-expanded={!isFolded(group)} title={isFolded(group) ? 'Show these rows' : 'Hide these rows'} data-testid="group-fold">
                            {isFolded(group) ? <ChevronRight /> : <ChevronDown />}
                            <span className="truncate">{group}</span>
                            {isFolded(group) && <span className="cnt">{dimensions.length}</span>}
                          </button>
                        </td>
                        <td colSpan={design.periods.length + outer} />
                      </tr>
                    )}
                    {!isFolded(group) && dimensions.map(dim => {
                      const r = rowIndex.get(dim.id)!;
                      const rowOn = !!range && r >= range.r0 && r <= range.r1;
                      const format = formats.get(dim.id)!;
                      const optimise = dim.optimise !== flips.includes(dim.id);
                      const locked = lockedLabels?.has(dim.name) ?? false;
                      const rowCheck = configuring ? undefined : checks.find(c => c.dim === dim.id);
                      return (
                        <React.Fragment key={dim.id}>
                        <tr
                          role="row"
                          data-row={dim.id}
                          onClick={e => clickRow(e, dim)}
                          className={`group/row ${titled ? 'in' : ''} ${spot === dim.id ? 'v-spot' : ''} ${showOptimise && optimise ? 'opt' : ''} ${reviewing ? 'flips' : ''}`}>
                          <td
                            className={`n ${rowOn ? 'on' : ''} ${changed.has(dim.id) && !showOptimise ? 'new' : ''}`}
                            title={changed.has(dim.id) ? 'Changed last' : undefined}
                            onMouseDown={e => { if (e.button !== 0 || reviewing) return; e.preventDefault(); selectBlock({ r, c: 0 }, { r, c: lastCol }); }}
                          >
                            {r + 1}
                          </td>
                          <td role="rowheader" className="name">
                            <div className="flex items-center gap-1.5 min-w-0">
                              {configuring && lockableLabels?.has(dim.name) && (
                                <button
                                  onClick={() => onToggleLock?.(dim.name)}
                                  disabled={lockDisabled}
                                  aria-pressed={locked}
                                  aria-label={`Lock ${dim.name}`}
                                  title={locked ? 'Locked: this row will not change' : 'Lock this row so it does not change'}
                                  className="shrink-0 p-0.5 rounded hover:bg-tint disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                  {locked ? <Lock className="h-3.5 w-3.5 text-[#B45309]" /> : <LockOpen className="h-3.5 w-3.5 text-faint" />}
                                </button>
                              )}
                              <span className="nm truncate">{dim.name}</span>
                              {rowCheck && <button className="warn" onClick={() => setOpenCheck(rowCheck.id)} title="Worth checking" aria-label={`Check ${dim.name}`} data-testid="row-check"><TriangleAlert /></button>}
                              <span className="ml-auto shrink-0 text-[11.5px] text-faint">{dim.unit}</span>
                            </div>
                          </td>
                          {details && <td className={`from ${keepSource ? 'kept' : ''}`} title={dim.formula ? rowSource(design, dim) : undefined} data-testid="row-source">{rowSource(design, dim)}</td>}
                          {design.periods.map((p, c) => {
                            const cell = design.cells[dim.id]?.[p.key];
                            const isActive = at?.r === r && at.c === c;
                            const isEditing = editing?.pos.r === r && editing.pos.c === c;
                            const key = `${dim.id}|${p.key}`;
                            const delta = moved.get(key);
                            const growth = yoys?.get(dim.id)?.get(p.key);
                            const text = cell ? format(cell.value) : '';
                            const corner = !!range && r === range.r1 && c === range.c1 && !configuring && !editing && !filling
                              && rows.slice(range.r0, range.r1 + 1).some(d => d.kind !== 'derived');
                            return (
                              <td
                                key={p.key}
                                id={cellId(dim.id, p.key)}
                                role="gridcell"
                                data-c={c}
                                data-active={isActive || undefined}
                                aria-selected={!!range && inRange(range, r, c)}
                                onMouseDown={e => {
                                  if (e.button !== 0 || isEditing || reviewing) return;
                                  e.preventDefault();
                                  finishEdit();
                                  gridRef.current?.focus({ preventScroll: true });
                                  select({ r, c }, e.shiftKey);
                                }}
                                onMouseEnter={e => { if (e.buttons !== 1) return; if (fillRef.current) pullFill({ r, c }); else if (at && !editing) setHead({ r, c }); }}
                                onDoubleClick={() => { if (!isEditing) startEdit({ r, c }); }}
                                className={[
                                  divider(c),
                                  cell && estimates.has(key) ? 'est' : cell && isReal(cell.status) ? 'given' : '',
                                  details && cell && isReal(cell.status) ? STATUS_CELL_CLASS[cell.status] : '',
                                  sources.has(key) ? 'src' : '',
                                  rowCheck && checks.some(c => c.dim === dim.id && c.period === p.key) ? 'odd' : '',
                                  filling && inRange(filling, r, c) ? 'fill' : '',
                                  delta ? 'moved' : '',
                                  range && rangeSize(range) > 1 && inRange(range, r, c) ? 'sel' : '',
                                  isActive ? 'act' : '',
                                  flash(key),
                                ].join(' ')}
                              >
                                {isEditing ? (
                                  <input
                                    autoFocus
                                    inputMode="decimal"
                                    onFocus={e => { const n = e.target.value.length; e.target.setSelectionRange(n, n); }}
                                    value={editing.value}
                                    onChange={e => setEdit({ pos: editing.pos, value: e.target.value })}
                                    onKeyDown={onEditKey}
                                    onBlur={() => finishEdit()}
                                    aria-label={`${dim.name}, ${p.label}`}
                                    data-testid="cell-input"
                                  />
                                ) : text.startsWith('(') ? <span className="neg">{text}</span> : text}
                                {growth && !isEditing && <span className={`yoy ${growth.startsWith('\u2212') ? 'dn' : ''}`} title={`Y/Y growth vs ${design.periods[c - (design.granularity === 'yearly' ? 1 : 4)]?.label}`} data-testid="yoy">{growth}</span>}
                                {delta && !isEditing && <span className="delta" data-testid="delta">{delta}</span>}
                                {corner && <span className="grip" data-testid="fill-handle" onMouseDown={e => { if (e.button !== 0) return; e.preventDefault(); e.stopPropagation(); startFill(range); }} onDoubleClick={e => e.stopPropagation()} />}
                              </td>
                            );
                          })}
                          {summaries.map((x, i) => {
                            const v = x.dimensions.includes(dim.id) ? x.values[dim.id] : undefined;
                            return (
                              <td key={x.id} className={`out sum ${i === 0 ? 'first' : ''} ${v !== undefined && summaryFromEstimates(x, dim.id) ? 'est' : ''}`} data-testid="summary">
                                {v === undefined ? '' : x.measure === 'cagr' || x.measure === 'change' ? percent(v) : formats.get(dim.id)!(v)}
                              </td>
                            );
                          })}
                          {showTrend && <td className={`out ${summaries.length ? '' : 'first'}`}><Trend design={design} dim={dim} width={widths.outer[widths.outer.length - 1] - 24} /></td>}
                          {showOptimise && (
                            <td className="out pin">
                              <button role="switch" aria-checked={optimise} aria-label={`Optimise ${dim.name}`} className="v-switch" onClick={() => void toggleOptimise(dim)} disabled={busy || pending.length > 0} title={optimise ? 'The optimiser may change this row' : 'The optimiser leaves this row alone'} />
                            </td>
                          )}
                          <td aria-hidden="true" />
                        </tr>
                        </React.Fragment>
                      );
                    })}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* ── Status bar ── */}
      <div className="shrink-0 min-h-7 px-4 py-1 border-t border-line2 flex items-center justify-between gap-x-4 flex-wrap text-[12px] text-faint tabular-nums select-none">
        {details && !saving && inputs.total > 0 ? (
          <span className="v-legend" data-testid="sheet-sources">
            <span>
              {inputs.user + inputs.file + inputs.web === 0
                ? 'All inputs are estimates. Type over them, or upload your data.'
                : inputs.user + inputs.file + inputs.web === inputs.total
                  ? 'No estimates left in the inputs'
                  : `${inputs.total - inputs.user - inputs.file - inputs.web} of ${inputs.total} inputs are still estimates`}
            </span>
            {REAL.filter(s => inputs[s] > 0).map(s => (
              <span key={s}><i className={STATUS_CELL_CLASS[s]} style={{ border: `1px solid ${STATUS_SWATCH_BORDER[s]}` }} />{STATUS_LABEL[s]} {inputs[s]}</span>
            ))}
          </span>
        ) : (
          <span role="status">
            {saving ? 'Saving…' : configuring && lockableLabels && lockableLabels.size > 0 ? `${lockedLabels?.size ?? 0} of ${lockableLabels.size} rows locked` : configuring || isEmpty ? '' : 'Type in any cell, or paste from Excel'}
          </span>
        )}
        {reviewing && <span className="ml-auto" data-testid="review-hint">Click a row to turn optimising on or off. Go back to change figures.</span>}
        {stats && (
          <span className="flex gap-4 ml-auto" data-testid="sheet-stats">
            {stats.average !== null && <span>Average <b className="font-semibold text-ink-muted">{num(stats.average)}</b></span>}
            <span>Count <b className="font-semibold text-ink-muted">{stats.count}</b></span>
            {stats.sum !== null && <span>Sum <b className="font-semibold text-ink-muted">{num(stats.sum)}</b></span>}
          </span>
        )}
      </div>

      {shownCheck && (
        <CheckCard
          key={shownCheck.id}
          check={shownCheck}
          at={shownCheck.period ? cellAt(shownCheck.dim, shownCheck.period) : rowAt(shownCheck.dim)}
          within={gridRef}
          onIgnore={() => { setOpenCheck(null); ignoreCheck(shownCheck.id); focusGrid(); }}
          onClose={() => setOpenCheck(null)}
        />
      )}
      <CellNote note={note} within={gridRef} onClose={() => setNote(null)} />
    </div>
  );
}
