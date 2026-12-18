import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

export interface Note { text: string; at: string }

/**
 * A short message attached to the part of the sheet it is about (`at`, a selector inside `within`).
 * It follows the sheet when it scrolls and goes away with the next key or click, or after a few seconds.
 */
export function CellNote({ note, within, onClose }: { note: Note | null; within: React.RefObject<HTMLElement | null>; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!note || !el) return;
    const place = () => {
      const grid = within.current;
      const box = (grid?.querySelector(note.at) ?? grid)?.getBoundingClientRect();
      if (!box) return;
      const below = box.bottom + 6 + el.offsetHeight < window.innerHeight;
      el.style.left = `${Math.max(8, Math.min(box.left, window.innerWidth - el.offsetWidth - 8))}px`;
      el.style.top = `${below ? box.bottom + 6 : box.top - 6 - el.offsetHeight}px`;
    };
    place();
    // once more when the sheet has drawn the change the message came with
    const raf = requestAnimationFrame(place);
    // the key or click that caused the message is still on its way up; only later ones close it
    const born = performance.now();
    const dismiss = (e: Event) => { if (e.timeStamp > born) close.current(); };
    const timer = setTimeout(() => close.current(), 5000);
    window.addEventListener('keydown', dismiss, true);
    window.addEventListener('pointerdown', dismiss, true);
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
      window.removeEventListener('keydown', dismiss, true);
      window.removeEventListener('pointerdown', dismiss, true);
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [note, within]);

  return createPortal(
    <div role="status" aria-live="polite">{note && <div ref={ref} className="v-cellnote" data-testid="cell-note">{note.text}</div>}</div>,
    document.body,
  );
}
