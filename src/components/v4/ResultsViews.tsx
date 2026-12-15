import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, Lock, MessageSquare, Table2, X } from 'lucide-react';
import { useGo } from '../../lib/links';
import { AskButton } from './AskButton';
import { periodLabel } from '../../lib/periods';
import { useStore } from '../../store/useStore';
import type { WorldModel, WorldModelTreeType, MacroCategory, TreeCategory, DataPoint } from '../../types/api';
import DraggableCanvas, { type CanvasNode } from './DraggableCanvas';
import { fmtNum, fmtDelta, pctNum, fmtPct, STRATEGY_NAME } from './format';

/* ───────────────────────── data helpers ───────────────────────── */

export interface ResultRow {
  id: string;
  label: string;
  group: string;
  original: number;
  final: number;
  delta: number;
  changePct: number;
  contribution: number;   // share of the EGR, in percent points
  points: DataPoint[];
  fixed: boolean;
}

const shortLabel = (label: string, group: string) => {
  const parts = label.split('|').map(s => s.trim());
  if (parts.length > 1 && parts[0] === group) return parts.slice(1).join(' | ');
  return label;
};

/** Flatten the tree into rows (categories, or the macro itself when it has none). */
export function treeRows(tree: WorldModelTreeType): ResultRow[] {
  const rows: ResultRow[] = [];
  (tree.macro_categories ?? []).forEach((m: MacroCategory, mi) => {
    const cats = m.categories ?? [];
    if (cats.length === 0) {
      rows.push({
        id: `m${mi}`, label: m.label, group: m.label, original: m.original_value, final: m.final_value, delta: m.delta,
        changePct: pctNum(m.change_pct), contribution: pctNum(m.egr_contribution_pct), points: [], fixed: m.delta === 0,
      });
      return;
    }
    cats.forEach((c: TreeCategory, ci) => {
      const pts = c.data_points ?? [];
      rows.push({
        id: `m${mi}c${ci}`, label: shortLabel(c.label, m.label), group: m.label,
        original: c.original_value, final: c.final_value, delta: c.delta, changePct: pctNum(c.change_pct),
        contribution: pctNum(c.egr_contribution_pct), points: pts,
        fixed: pts.length > 0 && pts.every(p => p.status === 'fixed'),
      });
    });
  });
  return rows;
}

export function cellCounts(tree: WorldModelTreeType) {
  let up = 0, down = 0, same = 0, fixed = 0;
  (tree.macro_categories ?? []).forEach(m => (m.categories ?? []).forEach(c => (c.data_points ?? []).forEach(p => {
    if (p.status === 'fixed') fixed++;
    else if (p.status === 'increased') up++;
    else if (p.status === 'decreased') down++;
    else same++;
  })));
  return { up, down, same, fixed, total: up + down + same + fixed };
}

/** Sum of original / final per period across a set of data points. */
export function perPeriod(points: DataPoint[]) {
  const map = new Map<string, { period: string; original: number; final: number }>();
  points.forEach(p => {
    const k = p.column || 'Value';
    const cur = map.get(k) ?? { period: k.replace(/_/g, ' ').replace(/^FY/, ''), original: 0, final: 0 };
    cur.original += p.original_value || 0;
    cur.final += p.final_value || 0;
    map.set(k, cur);
  });
  return [...map.values()];
}

function useWidth<T extends HTMLElement>(): [React.RefObject<T>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref as React.RefObject<T>, w];
}

/* ───────────────────────── KPI row ───────────────────────── */

export function ResultsKpis({ wm }: { wm: WorldModel }) {
  const tree = wm.world_model_tree!;
  const c = cellCounts(tree);
  const target = pctNum(tree.target_egr_pct ?? wm.egr_target_percentage);
  const achieved = pctNum(tree.final_egr_pct ?? wm.optimization_result?.final_egr_percentage);
  const seg = (n: number) => `${c.total ? (n / c.total) * 100 : 0}%`;
  return (
    <div className="v-kpis" data-testid="results-kpis">
      <div className="v-kpi">
        <div className="k">Plan total</div>
        <div className="v">{fmtNum(tree.original_total)}</div>
        <div className="s">Before the change</div>
      </div>
      <div className="v-kpi" style={{ animationDelay: '60ms' }}>
        <div className="k">Result</div>
        <div className="v blue">{fmtNum(tree.final_total)}</div>
        <div className="s">{fmtDelta(tree.total_delta)} · {tree.total_change_pct}</div>
      </div>
      <div className="v-kpi" style={{ animationDelay: '120ms' }}>
        <div className="k">Goal</div>
        <div className={`v ${wm.status === 'converged' ? 'ok' : ''}`}>{fmtPct(achieved, 2)}</div>
        <div className="s">
          Target {fmtPct(target, 1)} · {wm.status === 'converged' ? `reached in ${wm.optimization_result?.iterations ?? '—'} steps` : 'not fully reached'}
        </div>
      </div>
      <div className="v-kpi" style={{ animationDelay: '180ms' }}>
        <div className="k">Cells</div>
        <div className="cnt" aria-hidden="true">
          <i className="v-grow-x v-bar-move" style={{ width: seg(c.up), background: 'var(--blue)' }} />
          <i className="v-grow-x v-bar-move" style={{ width: seg(c.down), background: '#E07B39' }} />
          <i className="v-grow-x v-bar-move" style={{ width: seg(c.fixed), background: '#9AA6C2' }} />
          <i className="v-grow-x v-bar-move" style={{ width: seg(c.same), background: 'var(--line)' }} />
        </div>
        <div className="s">{c.up} higher · {c.down} lower · {c.fixed} fixed{c.same ? ` · ${c.same} same` : ''}</div>
      </div>
    </div>
  );
}

/* ───────────────────────── Breakdown ───────────────────────── */

export function Breakdown({ rows, onOpen, selectedId }: { rows: ResultRow[]; onOpen: (r: ResultRow) => void; selectedId?: string | null }) {
  const max = Math.max(1, ...rows.map(r => Math.abs(r.delta)));
  const total = rows.reduce((a, r) => a + Math.abs(r.delta), 0) || 1;
  const groups = [...new Set(rows.map(r => r.group))];
  return (
    <div className="v-card overflow-hidden" style={{ containerType: 'inline-size' }} data-testid="breakdown">
      <div className="v-bd px-4 py-2 border-b border-line text-[12px] font-semibold text-faint bg-[#FBFCFE]">
        <span>Row</span><span className="text-right">Plan</span><span className="text-right">Result</span><span className="text-center">Change</span><span className="text-right sh">Share</span>
      </div>
      {groups.map(g => (
        <div key={g}>
          {groups.length > 1 && <div className="px-4 pt-3 pb-1 v-label">{g}</div>}
          {rows.filter(r => r.group === g).map(r => {
            // the longest bar stops short of the edge so its label still fits
            const w = (Math.abs(r.delta) / max) * 30;
            const pos = r.delta >= 0;
            return (
              <button
                key={r.id}
                onClick={() => onOpen(r)}
                className={`w-full v-bd items-center px-4 py-2 text-left text-[13px] border-b border-line2 last:border-b-0 transition-colors ${
                  selectedId === r.id ? 'bg-tint' : 'hover:bg-[#FAFBFE]'}`}
              >
                <span className="truncate text-ink font-medium flex items-center gap-1.5">
                  {r.fixed && <Lock className="h-3 w-3 text-faint shrink-0" />}{r.label}
                </span>
                <span className="text-right tabular-nums text-ink-muted">{fmtNum(r.original)}</span>
                <span className="text-right tabular-nums text-ink font-semibold">{fmtNum(r.final)}</span>
                <span className="relative h-5" title={`${fmtDelta(r.delta)} (${fmtPct(r.changePct)})`}>
                  <span className="absolute left-1/2 top-0 bottom-0 w-px bg-line" />
                  <span
                    className={`absolute top-1 bottom-1 rounded-[3px] v-grow-x v-bar-move ${pos ? '' : 'neg'}`}
                    style={{ left: pos ? '50%' : `${50 - w}%`, width: `${Math.max(w, r.delta ? 0.8 : 0)}%`, background: pos ? 'var(--blue)' : '#E07B39' }}
                  />
                  <span className={`absolute top-0 text-[11.5px] tabular-nums font-semibold ${pos ? 'text-btn' : 'text-[#B8561F]'}`}
                    style={pos ? { right: `${Math.max(0, 50 - w - 2)}%`, transform: 'translateX(100%)', paddingLeft: 4 } : { left: `${Math.max(0, 50 - w - 2)}%`, transform: 'translateX(-100%)', paddingRight: 4 }}>
                    {fmtPct(r.changePct, 1)}
                  </span>
                </span>
                <span className="text-right tabular-nums text-ink-muted sh">{Math.round((Math.abs(r.delta) / total) * 100)}%</span>
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/* ───────────────────────── Waterfall ───────────────────────── */

export function Waterfall({ tree, rows, onOpen }: { tree: WorldModelTreeType; rows: ResultRow[]; onOpen: (r: ResultRow) => void }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<{ x: number; y: number; text: string } | null>(null);
  const steps = useMemo(() => {
    const sorted = [...rows].filter(r => r.delta !== 0).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
    const top = sorted.slice(0, 10);
    const rest = sorted.slice(10);
    const out: { label: string; delta: number; row?: ResultRow }[] = top.map(r => ({ label: r.label, delta: r.delta, row: r }));
    if (rest.length) out.push({ label: `${rest.length} others`, delta: rest.reduce((a, r) => a + r.delta, 0) });
    return out;
  }, [rows]);

  const H = 300, padL = 56, padR = 12, padT = 18, padB = 54;
  const W = Math.max(320, width);
  const bars: { label: string; y0: number; y1: number; kind: 'total' | 'up' | 'down'; value: number; row?: ResultRow }[] = [];
  let run = tree.original_total;
  bars.push({ label: 'Plan', y0: 0, y1: run, kind: 'total', value: run });
  steps.forEach(s => { bars.push({ label: s.label, y0: run, y1: run + s.delta, kind: s.delta >= 0 ? 'up' : 'down', value: s.delta, row: s.row }); run += s.delta; });
  bars.push({ label: 'Result', y0: 0, y1: tree.final_total, kind: 'total', value: tree.final_total });

  // The axis starts near the smallest running total so the changes stay visible
  const lows = bars.map(b => (b.kind === 'total' ? b.y1 : Math.min(b.y0, b.y1)));
  const highs = bars.map(b => Math.max(b.y0, b.y1));
  const lo0 = Math.min(...lows), hi = Math.max(...highs);
  const span = Math.max(1, hi - lo0);
  const lo = Math.max(0, lo0 - span * 0.35);
  const y = (v: number) => padT + (H - padT - padB) * (1 - (v - lo) / Math.max(1, hi - lo));
  const slot = (W - padL - padR) / bars.length;
  const bw = Math.min(46, slot * 0.62);
  const ticks = 4;
  const maxChars = Math.max(4, Math.floor(slot / 6.4));

  return (
    <div className="v-card p-4" data-testid="waterfall">
      <div className="flex items-baseline justify-between gap-3 flex-wrap mb-1">
        <div className="v-sec-h">From plan to result</div>
        <div className="v-sec-s">Each step is one row's change; click a step for details{lo > 0 ? ` · axis starts at ${fmtNum(lo)}` : ''}</div>
      </div>
      <div ref={ref} className="relative w-full">
        {width > 0 && (
          <svg width={W} height={H} role="img" aria-label="Waterfall from plan total to result total">
            {Array.from({ length: ticks + 1 }, (_, i) => lo + ((hi - lo) * i) / ticks).map((t, i) => (
              <g key={i}>
                <line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} stroke="#E9EEF6" />
                <text x={padL - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="#6F7A97">{fmtNum(t)}</text>
              </g>
            ))}
            {bars.map((b, i) => {
              const cx = padL + slot * i + slot / 2;
              const top = y(Math.max(b.y0, b.y1)), bot = b.kind === 'total' ? y(lo) : y(Math.min(b.y0, b.y1));
              const fill = b.kind === 'total' ? '#172C8A' : b.kind === 'up' ? '#1076E1' : '#E07B39';
              const next = bars[i + 1];
              const lbl = b.label.length > maxChars ? `${b.label.slice(0, maxChars - 1)}…` : b.label;
              return (
                <g key={i}
                  style={{ cursor: b.row ? 'pointer' : 'default' }}
                  onClick={() => b.row && onOpen(b.row)}
                  onMouseMove={e => setTip({ x: e.clientX, y: e.clientY, text: `${b.label}: ${b.kind === 'total' ? fmtNum(b.value) : fmtDelta(b.value)}` })}
                  onMouseLeave={() => setTip(null)}
                >
                  <rect className={`v-grow-y ${b.kind === 'down' ? 'down' : ''}`} style={{ animationDelay: `${Math.min(i, 12) * 35}ms` }} x={cx - bw / 2} y={top} width={bw} height={Math.max(2, bot - top)} rx={3} fill={fill} opacity={b.kind === 'total' ? 1 : 0.9} />
                  {next && <line x1={cx + bw / 2} x2={cx + slot - bw / 2} y1={y(b.y1)} y2={y(b.y1)} stroke="#9AA6C2" strokeDasharray="3 3" />}
                  <text x={cx} y={top - 5} textAnchor="middle" fontSize="11" fontWeight={600} fill={b.kind === 'down' ? '#B8561F' : '#0D1640'}>
                    {b.kind === 'total' ? fmtNum(b.value) : fmtDelta(b.value)}
                  </text>
                  <text x={cx} y={H - padB + 16} textAnchor="middle" fontSize="11" fill="#4A5677">
                    {lbl}
                  </text>
                </g>
              );
            })}
          </svg>
        )}
      </div>
      {tip && <div className="v-tip" style={{ left: tip.x + 12, top: tip.y + 12 }}>{tip.text}</div>}
    </div>
  );
}

/* ───────────────────────── Tree (draggable) ───────────────────────── */

type TNode = CanvasNode & { kind: 'root' | 'macro' | 'cat'; title: string; original: number; final: number; changePct: number; delta: number; row?: ResultRow; fixed?: boolean; folded?: boolean; childCount?: number };

function initialCollapsed(tree: WorldModelTreeType, rows: ResultRow[]) {
  const ids = (tree.macro_categories ?? []).map((m, mi) => ((m.categories ?? []).length ? `m${mi}` : null)).filter(Boolean) as string[];
  return new Set(rows.length > 14 ? ids : []);
}

export function TreeCanvas({ tree, layoutKey, rows, onOpen, selectedId, height = 540 }: {
  tree: WorldModelTreeType; layoutKey: string; rows: ResultRow[]; onOpen: (r: ResultRow) => void; selectedId?: string | null; height?: number | string;
}) {
  // Big trees start with their groups folded; click a group to unfold it
  const [collapsed, setCollapsed] = useState<Set<string>>(() => initialCollapsed(tree, rows));
  const [collapsedFor, setCollapsedFor] = useState(layoutKey);
  if (collapsedFor !== layoutKey) { setCollapsedFor(layoutKey); setCollapsed(initialCollapsed(tree, rows)); }
  const toggle = (id: string) => setCollapsed(c => { const n = new Set(c); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const { nodes, edges } = useMemo(() => {
    const W = 210, H = 66, gapY = 14;
    const macros = tree.macro_categories ?? [];
    // groups with many children wrap them into columns of PER_COL
    const PER_COL = 6;
    const slots = (n: number) => Math.max(1, Math.min(n, PER_COL));
    const leaves = macros.reduce((a, m, mi) => {
      const n = rows.filter(r => r.group === m.label).length;
      return a + (collapsed.has(`m${mi}`) ? 1 : slots(n));
    }, 0);
    const colH = leaves * (H + gapY);
    const ns: TNode[] = [];
    const es: { from: string; to: string; width: number; color: string; dashed?: boolean }[] = [];
    const maxDelta = Math.max(1, ...rows.map(r => Math.abs(r.delta)), ...macros.map(m => Math.abs(m.delta)));
    const ew = (d: number) => 1.2 + (Math.abs(d) / maxDelta) * 6;
    ns.push({ id: 'root', kind: 'root', x: 0, y: colH / 2 - H / 2, w: W, h: H, label: 'Total', title: 'Total', original: tree.original_total, final: tree.final_total, changePct: pctNum(tree.total_change_pct), delta: tree.total_delta });
    let yi = 0;
    macros.forEach((m, mi) => {
      const mid = `m${mi}`;
      const folded = collapsed.has(mid);
      const mine = rows.filter(r => r.group === m.label);
      const shown = folded ? [] : mine;
      const perCol = slots(shown.length);
      const ys = shown.map((_, j) => (yi + (j % perCol)) * (H + gapY));
      const xs = shown.map((_, j) => 600 + Math.floor(j / perCol) * (W + 40));
      const my = ys.length ? (Math.min(...ys) + Math.max(...ys)) / 2 : yi * (H + gapY);
      const hasCats = (m.categories ?? []).length > 0;
      if (hasCats) {
        ns.push({ id: mid, kind: 'macro', x: 300, y: my, w: W, h: H, label: `${m.label}. ${folded ? 'Folded' : 'Unfolded'}, ${mine.length} rows`, title: m.label, original: m.original_value, final: m.final_value, changePct: pctNum(m.change_pct), delta: m.delta, folded, childCount: mine.length });
        es.push({ from: 'root', to: mid, width: ew(m.delta), color: m.delta >= 0 ? '#9DBCE6' : '#EDB48F' });
        if (folded) { yi += 1; return; }
        shown.forEach((r, j) => {
          ns.push({ id: r.id, kind: 'cat', x: xs[j], y: ys[j], w: W, h: H, label: r.label, title: r.label, original: r.original, final: r.final, changePct: r.changePct, delta: r.delta, row: r, fixed: r.fixed });
          es.push({ from: mid, to: r.id, width: ew(r.delta), color: r.fixed ? '#B9C4D8' : r.delta >= 0 ? '#9DBCE6' : '#EDB48F', dashed: r.fixed });
        });
        yi += perCol;
      } else {
        const r = mine[0];
        ns.push({ id: r?.id ?? mid, kind: 'cat', x: 300, y: my, w: W, h: H, label: m.label, title: m.label, original: m.original_value, final: m.final_value, changePct: pctNum(m.change_pct), delta: m.delta, row: r });
        es.push({ from: 'root', to: r?.id ?? mid, width: ew(m.delta), color: m.delta >= 0 ? '#9DBCE6' : '#EDB48F' });
        yi += 1;
      }
    });
    return { nodes: ns, edges: es };
  }, [tree, rows, collapsed]);

  const maxAbs = Math.max(1, ...nodes.map(n => Math.abs(n.changePct)));
  return (
    <DraggableCanvas<TNode>
      layoutKey={layoutKey}
      nodes={nodes}
      edges={edges}
      selectedId={selectedId}
      height={height}
      label="Where the change comes from"
      onOpen={n => { if (n.kind === 'macro') { toggle(n.id); return 'stay'; } if (!n.row) return 'stay'; onOpen(n.row); }}
      refitOn={[...collapsed].sort().join(',')}
      renderNode={(n, { selected }) => {
        const pos = n.delta >= 0;
        const barW = Math.max(2, (Math.abs(n.changePct) / maxAbs) * (n.w - 24));
        const head = n.kind === 'root' ? '#172C8A' : n.kind === 'macro' ? '#1076E1' : null;
        return (
          <>
            <rect className="box" width={n.w} height={n.h} rx={9} fill="#fff" stroke={selected ? '#1076E1' : n.fixed ? '#B9C4D8' : '#C5D0E3'} strokeWidth={selected ? 2 : 1} strokeDasharray={n.fixed ? '5 4' : undefined} />
            {head && <rect width={4} height={n.h - 16} x={0} y={8} rx={2} fill={head} />}
            <text x={12} y={21} fontSize="12.5" fontWeight={700} fill="#0D1640">
              {n.title.length > 26 ? `${n.title.slice(0, 25)}…` : n.title}
            </text>
            <text x={12} y={39} fontSize="11.5" fill="#4A5677">{fmtNum(n.original)} → <tspan fontWeight={700} fill="#0D1640">{fmtNum(n.final)}</tspan></text>
            <text x={n.w - 10} y={39} fontSize="11.5" fontWeight={700} textAnchor="end" fill={n.fixed ? '#6F7A97' : pos ? '#0E6BD8' : '#B8561F'}>
              {n.fixed ? 'fixed' : fmtPct(n.changePct, 1)}
            </text>
            {n.kind === 'macro' && (
              <g transform={`translate(${n.w},${n.h / 2})`}>
                <circle r={10} fill="#fff" stroke="#9DBCE6" />
                <text y={4} textAnchor="middle" fontSize="12" fontWeight={700} fill="#0E6BD8">{n.folded ? '+' : '−'}</text>
                {n.folded && <text x={16} y={4} fontSize="11" fill="#6F7A97">{n.childCount} inside</text>}
              </g>
            )}
            <rect x={12} y={49} width={n.w - 24} height={5} rx={2.5} fill="#E9EEF6" />
            <rect x={12} y={49} width={barW} height={5} rx={2.5} fill={n.fixed ? '#B9C4D8' : pos ? '#1076E1' : '#E07B39'} />
          </>
        );
      }}
    />
  );
}

/* ───────────────────────── Row inspector ───────────────────────── */

export function PeriodBars({ points, height = 150 }: { points: DataPoint[]; height?: number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const data = perPeriod(points);
  if (data.length === 0) return null;
  const W = Math.max(220, width), H = height, padB = 22, padT = 8;
  const max = Math.max(1, ...data.map(d => Math.max(d.original, d.final)));
  const slot = W / data.length;
  const bw = Math.min(16, slot * 0.32);
  return (
    <div ref={ref} className="w-full">
      <div className="v-legend mb-1.5"><span><i style={{ background: '#9AA6C2' }} />Plan</span><span><i style={{ background: '#1076E1' }} />This scenario</span></div>
      {width > 0 && (
        <svg width={W} height={H} role="img" aria-label="Plan versus scenario by period">
          {data.map((d, i) => {
            const cx = slot * i + slot / 2;
            const h1 = ((H - padB - padT) * d.original) / max, h2 = ((H - padB - padT) * d.final) / max;
            return (
              <g key={d.period}>
                <rect className="v-grow-y" data-tip={`${d.period} plan ${fmtNum(d.original)}`} x={cx - bw - 1} y={H - padB - h1} width={bw} height={h1} rx={2} fill="#9AA6C2" />
                <rect className="v-grow-y" data-tip={`${d.period} scenario ${fmtNum(d.final)}`} x={cx + 1} y={H - padB - h2} width={bw} height={h2} rx={2} fill="#1076E1" />
                <text x={cx} y={H - 6} fontSize="10.5" textAnchor="middle" fill="#6F7A97">{d.period.length > 9 ? d.period.slice(-7) : d.period}</text>
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}

export function RowInspector({ row, onClose, closing = false }: { row: ResultRow; onClose: () => void; closing?: boolean }) {
  const go = useGo();
  const question = row.fixed ? `Why is ${row.label} locked, and what would change if I unlocked it?` : `Why does ${row.label} change by ${fmtPct(row.changePct)}?`;
  const inTable = useStore(s => !!s.datasetDesign?.dimensions.some(d => d.name === row.label));
  return (
    <aside className={`v-insp ${closing ? 'closing' : ''} w-[360px] max-w-full shrink-0 border-l border-line bg-white flex flex-col min-h-0`} aria-label="Row details" data-testid={closing ? undefined : 'row-inspector'}>
      <div className="h-[50px] shrink-0 flex items-center gap-2 pl-4 pr-2 border-b border-line2">
        <b className="flex-1 truncate text-[14px]">{row.label}</b>
        <button className="v-ib sm" onClick={onClose} aria-label="Close details"><X /></button>
      </div>
      <div key={row.id} className="v-fade-in flex-1 overflow-y-auto custom-scrollbar p-4 flex flex-col gap-4">
        <div className="grid grid-cols-3 gap-2">
          <div><div className="v-label">Plan</div><div className="text-[15px] font-semibold tabular-nums">{fmtNum(row.original)}</div></div>
          <div><div className="v-label">Result</div><div className="text-[15px] font-semibold tabular-nums text-btn">{fmtNum(row.final)}</div></div>
          <div><div className="v-label">Change</div><div className={`text-[15px] font-semibold tabular-nums ${row.delta >= 0 ? 'text-btn' : 'text-[#B8561F]'}`}>{fmtPct(row.changePct)}</div></div>
        </div>
        <div className="text-[12.5px] text-ink-muted">
          {row.group !== row.label && <>In <b className="text-ink">{row.group}</b> · </>}
          adds {fmtPct(row.contribution, 2)} to the total{row.fixed ? ' · locked, so it did not change' : ''}
        </div>
        <div className="flex gap-2 flex-wrap">
          {inTable && <button className="v-btn sec sm" onClick={() => go('table', { row: row.label })} data-testid="row-in-table"><Table2 />Show in the table</button>}
          <AskButton className="v-btn ghost sm" icon={<MessageSquare />} message={question} title={`Asks: ${question}`} testId="row-ask">Ask about it</AskButton>
        </div>
        {row.points.length > 0 && (
          <>
            <div>
              <div className="v-sec-h mb-1">By period</div>
              <PeriodBars points={row.points} />
            </div>
            <div>
              <div className="v-sec-h mb-1.5">Cells</div>
              <table className="w-full text-[12.5px] tabular-nums">
                <thead><tr className="text-faint text-[11.5px]"><th className="text-left font-semibold py-1">Period</th><th className="text-right font-semibold">Plan</th><th className="text-right font-semibold">Result</th><th className="text-right font-semibold">Change</th></tr></thead>
                <tbody>
                  {row.points.map((p, i) => (
                    <tr key={i} className="border-t border-line2">
                      <td className="py-1.5 pr-2">
                        <span className="flex items-center gap-1">
                          {p.column ? periodLabel(p.column) : p.label}
                          {p.status === 'fixed' && <Lock className="h-3 w-3 text-faint" />}
                          {p.provenance?.source_url && (
                            <a href={p.provenance.source_url} target="_blank" rel="noreferrer" title={p.provenance.source_name || p.provenance.source_url} className="text-btn"><ExternalLink className="h-3 w-3" /></a>
                          )}
                        </span>
                      </td>
                      <td className="text-right text-ink-muted">{fmtNum(p.original_value)}</td>
                      <td className="text-right font-semibold">{fmtNum(p.final_value)}</td>
                      <td className={`text-right ${p.delta >= 0 ? 'text-btn' : 'text-[#B8561F]'}`}>{p.change_pct}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </aside>
  );
}

export const strategyName = (s?: string | null) => (s ? STRATEGY_NAME[s] ?? s : '—');
