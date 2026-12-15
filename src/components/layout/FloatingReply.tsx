import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronsDownUp, ChevronsUpDown, ExternalLink } from 'lucide-react';
import { keepEndInView } from '../../lib/floating';

interface Props {
  children: ReactNode;
  /** Stays in view below the text, also when the text is cut short. */
  footer?: ReactNode;
  closing: boolean;
  onOpenChat: () => void;
  onHide?: () => void;
}

const SHORT = 104;

/**
 * The latest reply above the floating chat box. Long replies start short: resting the pointer on the
 * card shows all of it for a moment, "Show all" keeps it open.
 */
export default function FloatingReply({ children, footer, closing, onOpenChat, onHide }: Props) {
  const cardRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);
  const [pinned, setPinned] = useState(false);
  const [hover, setHover] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const long = height > SHORT + 4;
  const open = long && (pinned || hover);

  useLayoutEffect(() => {
    const text = textRef.current;
    if (!text) return;
    const ro = new ResizeObserver(() => setHeight(Math.ceil(text.getBoundingClientRect().height)));
    ro.observe(text);
    return () => ro.disconnect();
  }, []);
  useEffect(() => { if (!open && bodyRef.current) bodyRef.current.scrollTop = 0; }, [open]);
  useEffect(() => () => clearTimeout(timer.current), []);

  // The page behind makes room for the card, but stays still while the pointer only passes over it
  const peeking = hover && !pinned;
  useEffect(() => {
    const card = cardRef.current;
    if (!card || closing || peeking) return;
    const ro = new ResizeObserver(() => keepEndInView(card.offsetHeight + 8));
    ro.observe(card);
    return () => ro.disconnect();
  }, [closing, peeking]);
  useEffect(() => { if (closing) keepEndInView(0); return () => keepEndInView(0); }, [closing]);

  const hoverTo = (on: boolean) => (e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setHover(on), on ? 250 : 200);
  };

  return (
    <div ref={cardRef} className={`v-reply ${closing ? 'closing' : ''}`} inert={closing} data-testid={closing ? undefined : 'floating-reply'} onPointerEnter={hoverTo(true)} onPointerLeave={hoverTo(false)}>
      <span className="av"><img src="/brand/inferalytics-icon.svg" alt="" /></span>
      <div className="flex-1 min-w-0">
        <div
          ref={bodyRef}
          className={`rb custom-scrollbar ${open ? 'open' : long ? 'cut' : ''}`}
          style={{ maxHeight: open ? `min(${height}px, 50vh)` : SHORT }}
          data-testid="floating-text"
        >
          <div ref={textRef} className="flow-root">{children}</div>
        </div>
        {footer && <div className="pt-1.5">{footer}</div>}
        {long && (
          <button
            className="v-btn ghost sm -ml-2 mt-1"
            aria-expanded={open}
            onClick={() => { clearTimeout(timer.current); setHover(false); setPinned(!pinned); }}
            data-testid="floating-more"
          >
            {pinned ? <ChevronsDownUp /> : <ChevronsUpDown />}{pinned ? 'Show less' : hover ? 'Keep open' : 'Show all'}
          </button>
        )}
      </div>
      <div className="flex shrink-0 -mr-1 -mt-1">
        <button className="v-ib sm" title="Open the conversation" aria-label="Open the conversation" onClick={onOpenChat} data-testid="floating-open"><ExternalLink /></button>
        {onHide && <button className="v-ib sm" title="Hide" aria-label="Hide this reply" onClick={onHide} data-testid="floating-hide"><ChevronDown /></button>}
      </div>
    </div>
  );
}
