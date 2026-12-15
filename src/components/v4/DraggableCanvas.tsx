import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Maximize2, Minimize2, RotateCcw, Scan } from 'lucide-react';

export interface CanvasNode {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;               // accessible name
}

export interface CanvasEdge {
  from: string;
  to: string;
  width?: number;
  color?: string;
  dashed?: boolean;
}

interface Props<N extends CanvasNode> {
  /** Layout key: positions the user drags are remembered under it (localStorage). */
  layoutKey: string;
  nodes: N[];
  edges: CanvasEdge[];
  renderNode: (n: N, state: { selected: boolean }) => React.ReactNode;
  /** Opens a box's details. They show beside the canvas, so full screen ends unless this returns 'stay'. */
  onOpen?: (n: N) => void | 'stay';
  selectedId?: string | null;
  height?: number | string;
  label?: string;
  /** When this value changes the view is fitted again (e.g. groups were folded or unfolded). */
  refitOn?: string;
}

type View = { k: number; tx: number; ty: number };
const LS = (key: string) => `inferalytics-layout:${key}`;

function loadLayout(key: string): Record<string, { x: number; y: number }> {
  try { return JSON.parse(localStorage.getItem(LS(key)) || '{}'); } catch { return {}; }
}

/** Smooth horizontal-tree edge between the right side of a and the left side of b. */
export function treeEdgePath(a: CanvasNode, b: CanvasNode) {
  const x1 = a.x + a.w, y1 = a.y + a.h / 2, x2 = b.x, y2 = b.y + b.h / 2;
  if (x2 >= x1) {
    const mx = (x1 + x2) / 2;
    return `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`;
  }
  // b was dragged to the left of a: connect bottom → top instead
  const bx1 = a.x + a.w / 2, by1 = a.y + a.h, bx2 = b.x + b.w / 2, by2 = b.y;
  const my = (by1 + by2) / 2;
  return `M${bx1},${by1} C${bx1},${my} ${bx2},${my} ${bx2},${by2}`;
}

/**
 * Pan/zoom canvas whose boxes can be dragged. Interactions:
 * drag a box to move it · drag empty space to pan · Ctrl/⌘ + wheel to zoom ·
 * arrow keys move the focused box (Shift = bigger steps) · Enter opens it · Esc leaves full screen.
 */
export default function DraggableCanvas<N extends CanvasNode>({
  layoutKey, nodes, edges, renderNode, onOpen, selectedId, height = 520, label = 'Diagram', refitOn,
}: Props<N>) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [pos, setPos] = useState<Record<string, { x: number; y: number }>>(() => loadLayout(layoutKey));
  const [view, setView] = useState<View>({ k: 1, tx: 0, ty: 0 });
  const [full, setFull] = useState(false);
  const touched = useRef(false);
  const [mode, setMode] = useState<'idle' | 'pan' | 'drag'>('idle');
  const drag = useRef<null | { id: string | null; cx: number; cy: number; moved: boolean; pid: number; n0?: { x: number; y: number }; v0: View }>(null);
  const skipClick = useRef(false);

  const [dragId, setDragId] = useState<string | null>(null);
  // The last box moved stays drawn on top, so it can be picked up again where it was dropped.
  const [topId, setTopId] = useState<string | null>(null);

  // re-read the saved layout when the canvas switches to another model
  const [posKey, setPosKey] = useState(layoutKey);
  if (posKey !== layoutKey) { setPosKey(layoutKey); setPos(loadLayout(layoutKey)); }
  useEffect(() => { touched.current = false; }, [layoutKey]);

  const placed = nodes.map(n => (pos[n.id] ? { ...n, x: pos[n.id].x, y: pos[n.id].y } : n));
  const byId: Record<string, N> = {};
  placed.forEach(n => { byId[n.id] = n; });
  const placedRef = useRef(placed);
  useLayoutEffect(() => { placedRef.current = placed; });

  const size = () => {
    const r = svgRef.current?.getBoundingClientRect();
    return [r?.width || 800, r?.height || 500] as const;
  };

  const fit = useCallback(() => {
    const ps = placedRef.current;
    if (!ps.length) return;
    const [w, h] = size();
    const x0 = Math.min(...ps.map(n => n.x)), y0 = Math.min(...ps.map(n => n.y));
    const x1 = Math.max(...ps.map(n => n.x + n.w)), y1 = Math.max(...ps.map(n => n.y + n.h));
    // leave room for the toolbar (top) and the hint (bottom)
    const top = 52, bottom = 40;
    const k = Math.max(0.2, Math.min(1.25, (w - 48) / Math.max(1, x1 - x0), (h - top - bottom) / Math.max(1, y1 - y0)));
    setView({ k, tx: (w - (x1 - x0) * k) / 2 - x0 * k, ty: top + (h - top - bottom - (y1 - y0) * k) / 2 - y0 * k });
  }, []);

  // fit on first paint, on resize and whenever the content changes (until the user moves the view)
  const contentKey = nodes.map(n => `${n.id}:${n.x},${n.y},${n.w},${n.h}`).join('|') + `@${layoutKey}`;
  useLayoutEffect(() => { if (!touched.current) fit(); }, [contentKey, fit]);
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const ro = new ResizeObserver(() => { if (!touched.current) fit(); });
    ro.observe(svg);
    return () => ro.disconnect();
  }, [fit]);
  useEffect(() => { requestAnimationFrame(fit); }, [full, fit]);
  const firstRefit = useRef(true);
  useLayoutEffect(() => {
    if (firstRefit.current) { firstRefit.current = false; return; }
    touched.current = false;
    fit();
  }, [refitOn, fit]);

  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setFull(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [full]);

  // Full screen goes into the browser's top layer: above the top bar and the chat box, whatever contains the canvas
  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (full && el?.isConnected && !el.matches(':popover-open')) el.showPopover();
  }, [full]);

  const openNode = (n: N) => { if (onOpen && onOpen(n) !== 'stay') setFull(false); };

  const toSvg = (cx: number, cy: number) => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: cx - r.left, y: cy - r.top };
  };

  const zoomAt = (qx: number, qy: number, f: number) => {
    touched.current = true;
    setView(v => {
      const k2 = Math.max(0.2, Math.min(2.5, v.k * f));
      return { k: k2, tx: qx - (qx - v.tx) * (k2 / v.k), ty: qy - (qy - v.ty) * (k2 / v.k) };
    });
  };

  const save = (id: string, x: number, y: number) => {
    setPos(p => {
      const next = { ...p, [id]: { x: Math.round(x), y: Math.round(y) } };
      try { localStorage.setItem(LS(layoutKey), JSON.stringify(next)); } catch { /* quota */ }
      return next;
    });
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const g = (e.target as Element).closest('[data-node]') as SVGGElement | null;
    const id = g?.getAttribute('data-node') ?? null;
    drag.current = { id, cx: e.clientX, cy: e.clientY, moved: false, pid: e.pointerId, n0: id ? { x: byId[id].x, y: byId[id].y } : undefined, v0: view };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    if (!d.moved) {
      if (Math.hypot(e.clientX - d.cx, e.clientY - d.cy) < 4) return;
      d.moved = true;
      svgRef.current?.setPointerCapture(d.pid);   // capture only after a real move so clicks still open boxes
      setMode(d.id ? 'drag' : 'pan');
      setDragId(d.id);
      setTopId(d.id);
    }
    touched.current = true;
    const dx = e.clientX - d.cx, dy = e.clientY - d.cy;
    if (d.id && d.n0) {
      const nx = d.n0.x + dx / view.k, ny = d.n0.y + dy / view.k;
      setPos(p => ({ ...p, [d.id!]: { x: nx, y: ny } }));
    } else {
      setView({ ...d.v0, tx: d.v0.tx + dx, ty: d.v0.ty + dy });
    }
  };

  const onPointerUp = () => {
    const d = drag.current;
    if (d?.moved) {
      skipClick.current = true;
      setTimeout(() => { skipClick.current = false; }, 0);
      if (d.id) { const p = pos[d.id] ?? byId[d.id]; save(d.id, p.x, p.y); }
    }
    drag.current = null;
    setMode('idle');
    setDragId(null);
  };

  // wheel zoom needs a non-passive listener
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      const q = toSvg(e.clientX, e.clientY);
      zoomAt(q.x, q.y, Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.004));
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  });

  const onKeyDown = (e: React.KeyboardEvent, n: N) => {
    const s = e.shiftKey ? 40 : 10;
    const d = ({ ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] } as Record<string, number[]>)[e.key];
    if (d) { e.preventDefault(); e.stopPropagation(); save(n.id, n.x + d[0] / view.k, n.y + d[1] / view.k); return; }
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openNode(n); }
  };

  const resetLayout = () => {
    try { localStorage.removeItem(LS(layoutKey)); } catch { /* ignore */ }
    setPos({});
    touched.current = false;
    requestAnimationFrame(fit);
  };

  return (
    <div
      ref={wrapRef}
      popover={full ? 'manual' : undefined}
      className={`v-cv ${full ? 'full' : ''}`}
      style={full ? undefined : { height }}
      data-testid="canvas"
      data-layout-key={layoutKey}
    >
      <svg
        ref={svgRef}
        className={`stage ${mode === 'pan' ? 'panning' : ''}`}
        role="group"
        aria-label={label}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onClickCapture={e => { if (skipClick.current) { e.stopPropagation(); e.preventDefault(); } }}
      >
        <g transform={`translate(${view.tx},${view.ty}) scale(${view.k})`}>
          <g>
            {edges.map((e, i) => {
              const a = byId[e.from], b = byId[e.to];
              if (!a || !b) return null;
              return (
                <path key={i} d={treeEdgePath(a, b)} fill="none" stroke={e.color ?? '#A9BAD4'} strokeWidth={e.width ?? 1.5}
                  strokeDasharray={e.dashed ? '4 4' : undefined} strokeLinecap="round" />
              );
            })}
          </g>
          <g>
            {[...placed.filter(n => n.id !== (dragId ?? topId)), ...placed.filter(n => n.id === (dragId ?? topId))].map(n => (
              <g
                key={n.id}
                data-node={n.id}
                className={`node ${dragId === n.id ? 'dragging' : ''}`}
                transform={`translate(${n.x},${n.y})`}
                tabIndex={0}
                role="button"
                aria-label={`${n.label}. Arrow keys move it, Enter opens details`}
                onClick={() => openNode(n)}
                onKeyDown={e => onKeyDown(e, n)}
              >
                {renderNode(n, { selected: n.id === selectedId })}
              </g>
            ))}
          </g>
        </g>
      </svg>

      <div className="tools-area">
      <div className="tools" onPointerDown={e => e.stopPropagation()}>
        <button onClick={() => { const [sw, sh] = size(); zoomAt(sw / 2, sh / 2, 1 / 1.2); }} aria-label="Zoom out" title="Zoom out">−</button>
        <button onClick={() => { const [sw, sh] = size(); zoomAt(sw / 2, sh / 2, 1 / view.k); }} title="Actual size" data-testid="canvas-zoom">{Math.round(view.k * 100)}%</button>
        <button onClick={() => { const [sw, sh] = size(); zoomAt(sw / 2, sh / 2, 1.2); }} aria-label="Zoom in" title="Zoom in">+</button>
        <button onClick={() => { touched.current = false; fit(); }} title="Fit everything in view"><Scan /><span>Fit</span></button>
        <button onClick={resetLayout} title="Put every box back where it started" data-testid="canvas-reset"><RotateCcw /><span>Reset</span></button>
        <button onClick={() => setFull(f => !f)} title={full ? 'Exit full screen (Esc)' : 'Full screen'} data-testid="canvas-full">
          {full ? <Minimize2 /> : <Maximize2 />}<span>{full ? 'Exit' : 'Full screen'}</span>
        </button>
      </div>
      </div>
      <div className="hint">Drag boxes to arrange · drag empty space to pan · Ctrl/⌘ + scroll to zoom</div>
    </div>
  );
}
