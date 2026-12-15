import { useEffect, useRef, useState, type RefObject } from 'react';

/** Motion tokens, shared with v4.css (--e-out, --e-emph). */
export const EASE_OUT = 'cubic-bezier(.2,.8,.2,1)';
export const EASE_EMPH = 'cubic-bezier(.3,0,0,1)';

export const reducedMotion = () =>
  typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * Plays a short enter animation on `ref` whenever `key` changes, so swapped content
 * (a new view, tab, scenario or workspace) visibly arrives instead of snapping in.
 * With `order`, content moving to a later item rises from below and to an earlier one
 * drops from above; without it, content rises.
 */
export function useSwap(ref: RefObject<HTMLElement | null>, key: string | number | null | undefined, order?: readonly string[]) {
  const prev = useRef<typeof key>(key);
  useEffect(() => {
    const el = ref.current;
    const from = prev.current;
    prev.current = key;
    if (!el || reducedMotion() || typeof el.animate !== 'function') return;
    let d = 1;
    if (order && from != null && key != null) {
      const a = order.indexOf(String(from)), b = order.indexOf(String(key));
      if (a >= 0 && b >= 0 && b < a) d = -1;
    }
    el.animate(
      [{ opacity: 0, transform: `translateY(${d * 12}px)` }, { opacity: 1, transform: 'none' }],
      { duration: 300, easing: EASE_OUT },
    );
  }, [ref, key, order]);
}

/**
 * Keeps a value mounted for `ms` after it goes away, with `closing` set meanwhile,
 * so panels, menus, dialogs and cards can play their exit animation.
 * Pass `same` when `value` is rebuilt on every render.
 */
export function usePresence<T>(
  value: T | null | undefined | false,
  ms = 200,
  same: (a: T, b: T) => boolean = Object.is,
): { shown: T | null; closing: boolean } {
  const [kept, setKept] = useState<T | null>(value || null);
  if (value && (kept === null || !same(value, kept))) setKept(value);
  const closing = !value && kept !== null;
  useEffect(() => {
    if (!closing) return;
    const t = setTimeout(() => setKept(null), reducedMotion() ? 0 : ms);
    return () => clearTimeout(t);
  }, [closing, ms]);
  return { shown: (value || kept) ?? null, closing };
}

/** Waits for an exit animation before running `fn` (no wait with reduced motion). */
export const afterExit = (ms = 220) =>
  new Promise<void>(r => setTimeout(r, reducedMotion() ? 0 : ms));

/**
 * True once `open` has been false at least once, so a panel that is open when the page
 * loads does not slide in, but every later opening does.
 */
export function useReopened(open: boolean): boolean {
  const [wasClosed, setWasClosed] = useState(!open);
  if (!open && !wasClosed) setWasClosed(true);
  return open && wasClosed;
}

type CellValues = Record<string, number | null | undefined>;

/**
 * Class for table cells whose value just changed, so edits and new figures flash once.
 * `values` must be memoised. Nothing flashes on first load or when `scope` (the workspace) changes.
 */
export function useCellFlash(values: CellValues, scope: string | null | undefined): (key: string) => string {
  const [state, setState] = useState<{ values: CellValues; scope: typeof scope; changed: Set<string>; turn: number }>(
    () => ({ values, scope, changed: new Set(), turn: 0 }),
  );
  if (state.values !== values || state.scope !== scope) {
    const changed = new Set<string>();
    if (state.scope === scope && Object.keys(state.values).length > 0) {
      for (const k in values) if (values[k] != null && values[k] !== state.values[k]) changed.add(k);
    }
    // two identical animations take turns, so a cell changed twice in a row flashes twice
    setState({ values, scope, changed, turn: changed.size ? state.turn + 1 : state.turn });
  }
  return key => (state.changed.has(key) ? `v-flash ${state.turn % 2 ? 'b' : ''}` : '');
}
