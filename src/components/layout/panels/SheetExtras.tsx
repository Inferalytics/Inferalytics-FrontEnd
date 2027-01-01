import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Check as CheckIcon, LineChart, Percent, SlidersHorizontal } from 'lucide-react';
import { Menu } from '../../v4/Menu';
import type { DatasetDesign, DesignDimension } from '../../../types/api';
import { trendLine, type Scale, type SheetView } from '../../../lib/sheetView';
import type { Check } from '../../../lib/sheetChecks';

/** A small panel attached to a part of the sheet. A click outside or Escape closes it. */
export function Pop({ at, within, width, label, onClose, children, testid }: { at: string; within: React.RefObject<HTMLElement | null>; width: number; label: string; onClose: () => void; children: React.ReactNode; testid?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const place = () => {
      const box = within.current?.querySelector(at)?.getBoundingClientRect();
      if (!box) return;
      const below = box.bottom + 4 + el.offsetHeight < window.innerHeight - 8;
      el.style.left = `${Math.max(8, Math.min(box.left, window.innerWidth - el.offsetWidth - 8))}px`;
      el.style.top = `${below ? box.bottom + 4 : Math.max(8, box.top - 4 - el.offsetHeight)}px`;
    };
    place();
    const size = new ResizeObserver(place);
    size.observe(el);
    const down = (e: PointerEvent) => { if (!el.contains(e.target as Node)) close.current(); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close.current(); } };
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('keydown', key, true);
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      size.disconnect();
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [at, within]);
  return createPortal(<div ref={ref} role="dialog" aria-label={label} className="v-sheetpop" style={{ width }} data-testid={testid}>{children}</div>, document.body);
}

/** What looks wrong. It is corrected by asking for it in the conversation. */
export function CheckCard({ check, at, within, onIgnore, onClose }: { check: Check; at: string; within: React.RefObject<HTMLElement | null>; onIgnore: () => void; onClose: () => void }) {
  return (
    <Pop at={at} within={within} width={300} label="Worth checking" onClose={onClose} testid="check-card">
      <p className="say">{check.text}</p>
      <div className="acts">
        <button className="v-btn ghost sm" onClick={onIgnore} data-testid="check-ignore">Ignore</button>
      </div>
    </Pop>
  );
}

const TH = 14;
/** A row's figures as a tiny line; projected periods are dashed. */
export function Trend({ design, dim, width }: { design: DatasetDesign; dim: DesignDimension; width: number }) {
  const line = trendLine(design, dim, width, TH);
  if (!line) return null;
  return (
    <svg className="trend" viewBox={`-2 -2 ${width + 4} ${TH + 4}`} width={width + 4} height={TH + 4} aria-hidden="true">
      <polyline points={line.past} />
      {line.future && <polyline points={line.future} strokeDasharray="2.5 2" />}
      <circle cx={line.end[0]} cy={line.end[1]} r="1.8" />
    </svg>
  );
}

const SCALES: { id: Scale; label: string; title: string }[] = [
  { id: 'full', label: '1,000', title: 'Full figures' },
  { id: 'K', label: 'K', title: 'Thousands, e.g. 4,500K' },
  { id: 'M', label: 'M', title: 'Millions, e.g. 4.5M' },
];

/** What shows in the sheet besides the figures. */
export function ViewMenu({ view, onChange }: { view: SheetView; onChange: (v: SheetView) => void }) {
  return (
    <Menu align="right" width={220} trigger={({ open, toggle }) => (
      <button className="v-btn ghost sm" onClick={toggle} aria-haspopup="menu" aria-expanded={open} data-testid="sheet-view"><SlidersHorizontal />View</button>
    )}>
      {() => (
        <div data-testid="view-options">
          <div className="v-scale" role="group" aria-label="Show figures in">
            {SCALES.map(s => <button key={s.id} title={s.title} aria-label={s.title} aria-pressed={view.scale === s.id} onClick={() => onChange({ ...view, scale: s.id })}>{s.label}</button>)}
          </div>
          <div className="v-msep" />
          <button role="menuitemcheckbox" aria-checked={view.yoy} className="v-mi" onClick={() => onChange({ ...view, yoy: !view.yoy })} data-testid="view-yoy"><Percent />Y/Y under figures{view.yoy && <CheckIcon className="ck" />}</button>
          <button role="menuitemcheckbox" aria-checked={view.trend} className="v-mi" onClick={() => onChange({ ...view, trend: !view.trend })}><LineChart />Trend{view.trend && <CheckIcon className="ck" />}</button>
        </div>
      )}
    </Menu>
  );
}
