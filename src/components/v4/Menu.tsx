import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePresence } from '../../lib/motion';

/**
 * Anchored popover menu: closes on outside click, Escape, or when an item calls close().
 * `align` controls which edge of the trigger the menu lines up with. The menu is drawn in a
 * layer on top of the page and kept inside the window, so a panel edge can never clip it.
 */
export function Menu({
  trigger,
  children,
  align = 'left',
  width = 260,
  className = '',
  open: controlledOpen,
  onOpenChange,
  placement = 'down',
}: {
  trigger: (props: { open: boolean; toggle: () => void }) => React.ReactNode;
  children: (close: () => void) => React.ReactNode;
  align?: 'left' | 'right';
  width?: number;
  className?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** 'up' opens above the trigger, for triggers near the bottom of the window */
  placement?: 'down' | 'up';
}) {
  const [innerOpen, setInnerOpen] = useState(false);
  const open = controlledOpen ?? innerOpen;
  const setOpen = (v: boolean) => { if (onOpenChange) onOpenChange(v); else setInnerOpen(v); };
  const ref = useRef<HTMLDivElement>(null);
  const presence = usePresence(open || null, 140);
  const popRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number; maxHeight: number } | null>(null);

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const r = ref.current?.getBoundingClientRect();
      if (!r) return;
      const w = Math.min(width, window.innerWidth - 16);
      const want = align === 'right' ? r.right - w : r.left;
      const left = Math.max(8, Math.min(want, window.innerWidth - w - 8));
      if (placement === 'up') {
        const bottom = window.innerHeight - r.top + 6;
        setPos({ left, bottom, maxHeight: Math.max(160, r.top - 14) });
        return;
      }
      const top = r.bottom + 6;
      setPos({ left, top, maxHeight: Math.max(160, window.innerHeight - top - 8) });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); };
  }, [open, align, width, placement]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t) || popRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('mousedown', onDown); window.removeEventListener('keydown', onKey); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <div className={`relative ${className}`} ref={ref}>
      {trigger({ open, toggle: () => setOpen(!open) })}
      {presence.shown && pos && createPortal(
        <div
          ref={popRef}
          role="menu"
          className={`v-pop ${presence.closing ? 'closing' : ''}`}
          style={{ position: 'fixed', zIndex: 70, width: Math.min(width, window.innerWidth - 16), left: pos.left, top: pos.top, bottom: pos.bottom, maxHeight: pos.maxHeight, overflowY: 'auto' }}
        >
          {children(() => setOpen(false))}
        </div>,
        document.body,
      )}
    </div>
  );
}

/** Centered confirmation / form dialog. */
export function Dialog({ open, onClose, children, width }: { open: boolean; onClose: () => void; children: React.ReactNode; width?: number }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  const { shown, closing } = usePresence(open ? children : null, 160);
  if (!shown) return null;
  return (
    <>
      <div className={`v-scrim ${closing ? 'closing' : ''}`} onClick={closing ? undefined : onClose} />
      <div className={`v-dlg ${closing ? 'closing' : ''}`} role="dialog" aria-modal="true" style={width ? { width: `min(${width}px, 92vw)` } : undefined}>{shown}</div>
    </>
  );
}
