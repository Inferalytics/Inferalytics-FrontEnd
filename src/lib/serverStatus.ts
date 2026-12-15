import { create } from 'zustand';

/** Since when a page has been waiting for the server; null while answers come at a normal speed. */
export const useServerStatus = create<{ slowSince: number | null }>(() => ({ slowSince: null }));

const SLOW_MS = 8000;
const waiting = new Map<symbol, number>();
const update = () => {
  const oldest = Math.min(...waiting.values());
  const slowSince = Date.now() - oldest >= SLOW_MS ? oldest : null;
  if (slowSince !== useServerStatus.getState().slowSince) useServerStatus.setState({ slowSince });
};

/** Call when a request leaves; call the result when its answer (or failure) is there. */
export const serverCall = () => {
  const key = Symbol();
  waiting.set(key, Date.now());
  const timer = setTimeout(update, SLOW_MS + 20);
  return () => {
    clearTimeout(timer);
    if (waiting.delete(key)) update();
  };
};
