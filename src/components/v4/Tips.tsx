import { useEffect, useRef, useState } from 'react';

const DELAY = 60;     // long enough not to flash while the pointer only crosses a button
const GAP = 7;

interface Tip { el: Element; text: string; next?: boolean }

const textOf = (el: Element) => (el.getAttribute('data-tip') || el.getAttribute('title') || '').trim();
const find = (t: EventTarget | null) => {
  for (let el = t instanceof Element ? t.closest('[title],[data-tip]') : null; el; el = el.parentElement?.closest('[title],[data-tip]') ?? null) if (textOf(el)) return el;
  return null;
};

/**
 * One tooltip for the whole app. It takes over every `title` (and `data-tip`, for drawings), so hints
 * appear at once and in the app's own style instead of the browser's slow grey box.
 */
export function Tips() {
  const ref = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<Tip | null>(null);

  useEffect(() => {
    let current: Tip | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let hiding: ReturnType<typeof setTimeout> | undefined;
    let closedAt = 0;

    // While a hint is up its title is empty, which keeps the browser from showing its own.
    // It is put back afterwards, unless the app has changed it meanwhile.
    const watcher = new MutationObserver(() => {
      if (!current) return;
      const now = current.el.getAttribute('title');
      if (now === '') return;
      if (now === null) { if (!current.el.hasAttribute('data-tip')) close(); return; }
      current = { el: current.el, text: now, next: true };
      current.el.setAttribute('title', '');
      setTip(t => (t ? current : t));
    });
    const close = () => {
      clearTimeout(timer);
      if (!current) return;
      watcher.disconnect();
      if (current.el.getAttribute('title') === '') current.el.setAttribute('title', current.text);
      current = null;
      closedAt = Date.now();
      // stays up while the pointer crosses the gap to the next button, so it moves instead of blinking
      hiding = setTimeout(() => setTip(null), 70);
    };
    const open = (el: Element) => {
      if (current?.el === el) return;
      const next = !!current || Date.now() - closedAt < 300;   // going from one button to the next
      close();
      current = { el, text: textOf(el), next };
      if (el.hasAttribute('title')) el.setAttribute('title', '');
      watcher.observe(el, { attributes: true, attributeFilter: ['title'] });
      const show = () => { clearTimeout(hiding); if (current?.el === el && el.isConnected) setTip(current); };
      if (next) show(); else timer = setTimeout(show, DELAY);
    };

    const over = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      if (current && e.target instanceof Node && current.el.contains(e.target) && (e.target as Element).closest?.('[title],[data-tip]') === current.el) return;
      const el = find(e.target);
      if (el) open(el); else close();
    };
    const focus = (e: FocusEvent) => {
      const el = e.target instanceof Element && e.target.matches('button:focus-visible, a:focus-visible, [role=button]:focus-visible') ? find(e.target) : null;
      if (el) open(el); else close();
    };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    // a pressed button has done its job; its hint would cover what opens
    const press = () => { clearTimeout(timer); clearTimeout(hiding); setTip(null); };
    document.addEventListener('pointerover', over);
    document.documentElement.addEventListener('pointerleave', close);
    document.addEventListener('pointerdown', press, true);
    document.addEventListener('focusin', focus);
    document.addEventListener('focusout', close);
    document.addEventListener('keydown', key);
    window.addEventListener('scroll', press, true);
    window.addEventListener('blur', close);
    return () => {
      close();
      document.removeEventListener('pointerover', over);
      document.documentElement.removeEventListener('pointerleave', close);
      document.removeEventListener('pointerdown', press, true);
      document.removeEventListener('focusin', focus);
      document.removeEventListener('focusout', close);
      document.removeEventListener('keydown', key);
      window.removeEventListener('scroll', press, true);
      window.removeEventListener('blur', close);
    };
  }, []);

  useEffect(() => {
    const box = ref.current;
    if (!box || !tip) return;
    // last one opened is on top, also over a full-screen canvas
    if (box.matches(':popover-open')) box.hidePopover();
    box.showPopover();
    const a = tip.el.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    const W = window.innerWidth, H = window.innerHeight;
    const keep = (v: number, size: number, max: number) => Math.max(8, Math.min(v, max - size - 8));
    let side = tip.el.closest('[data-tip-side]')?.getAttribute('data-tip-side') ?? 'bottom';
    if (side === 'left' && a.left - GAP - b.width < 8) side = 'bottom';
    if (side === 'right' && a.right + GAP + b.width > W - 8) side = 'bottom';
    if (side === 'bottom' && a.bottom + GAP + b.height > H - 8) side = 'top';
    const x = side === 'left' ? a.left - GAP - b.width : side === 'right' ? a.right + GAP : keep(a.left + a.width / 2 - b.width / 2, b.width, W);
    const y = side === 'bottom' ? a.bottom + GAP : side === 'top' ? Math.max(8, a.top - GAP - b.height) : keep(a.top + a.height / 2 - b.height / 2, b.height, H);
    box.style.left = `${Math.round(x)}px`;
    box.style.top = `${Math.round(y)}px`;
    box.dataset.side = side;
  }, [tip]);

  if (!tip) return null;
  const key = tip.text.match(/^(.+?) \((Ctrl\+.|[A-Z]|Esc)\)$/);
  return (
    <div ref={ref} popover="manual" role="tooltip" className={`v-hint ${tip.next ? 'next' : ''}`} data-testid="tip">
      {key ? <>{key[1]}<kbd>{key[2]}</kbd></> : tip.text}
    </div>
  );
}
