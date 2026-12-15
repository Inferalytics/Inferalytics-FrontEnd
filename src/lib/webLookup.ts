import { create } from 'zustand';
import api from '../api';
import { authFetch } from '../api/axiosClient';
import type { DatasetDesign } from '../types/api';
import { createSseParser } from './agentStream';
import { webValues, type WebValue } from './webReview';

/** A web lookup for an approved table: first it runs, then its values wait for the user's decision. */
export interface WebLookup {
  batchId: string;
  before: DatasetDesign;
  phase: 'running' | 'review';
  metric: string;
  done: number;
  total: number;
  values: WebValue[];
}

// Kept for the tab, so a reload does not skip the decision: the server has written the values by then
const KEY = 'inferalytics-web-lookup';
const saved = (): WebLookup | null => { try { return JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as WebLookup | null; } catch { return null; } };

export const useWebLookup = create<{ lookup: WebLookup | null }>(() => ({ lookup: saved() }));
useWebLookup.subscribe(({ lookup }) => {
  try { if (lookup) sessionStorage.setItem(KEY, JSON.stringify(lookup)); else sessionStorage.removeItem(KEY); } catch { /* private mode */ }
});
const set = (lookup: WebLookup | null) => useWebLookup.setState({ lookup });

let running: AbortController | null = null;
export const stopWebLookup = () => running?.abort();
export const closeWebLookup = () => set(null);

/** Compare the table with how it was when the lookup started and leave the differences for review. */
async function review(l: WebLookup, found: { metric: string; value: number; source: string; confidence?: number | null }[]): Promise<'review' | 'none'> {
  const now = await api.getDatasetDesign(l.batchId);
  const values = now ? webValues(l.before, now, found) : [];
  set(values.length ? { ...l, phase: 'review', values } : null);
  return values.length ? 'review' : 'none';
}

/** A lookup cut off by a reload: what it had found by then still needs a decision. */
export async function resumeWebLookup(batchId: string): Promise<void> {
  const l = useWebLookup.getState().lookup;
  if (!l || running || l.batchId !== batchId || l.phase !== 'running') return;
  await review(l, []).catch(() => undefined);
}

export async function runWebLookup(batchId: string, before: DatasetDesign, domain: string, onProgress: (text: string) => void): Promise<'review' | 'none' | 'failed'> {
  const total = before.dimensions.filter(d => d.kind === 'input').length;
  let l: WebLookup = { batchId, before, phase: 'running', metric: '', done: 0, total, values: [] };
  const found: { metric: string; value: number; source: string; confidence?: number | null }[] = [];
  const mine = new AbortController();
  running = mine;
  set(l);
  let failed = false;
  try {
    // the stream reads the server's active workspace
    await api.ensureBatch(batchId);
    const res = await authFetch(`/optimization/data-population/stream-web-benchmarks?domain=${encodeURIComponent(domain)}`, {
      headers: { Accept: 'text/event-stream' }, signal: mine.signal,
    });
    if (!res.ok || !res.body) throw new Error(`Web lookup ${res.status}`);
    const parser = createSseParser((type, raw) => {
      const data = (raw ?? {}) as Record<string, unknown>;
      const metric = String(data.Metric ?? data.metric ?? '');
      if (type === 'error') failed = true;
      if (type === 'researching') {
        l = { ...l, metric };
        onProgress(`Looking up ${metric} (${Math.min(l.done + 1, total)} of ${total})…`);
      }
      if (type === 'benchmark' && typeof data.Value === 'number') found.push({ metric, value: data.Value, source: String(data.source_name ?? ''), confidence: typeof data.confidence === 'number' ? data.confidence : null });
      if (type === 'benchmark' || type === 'not_found') l = { ...l, done: l.done + 1 };
      set(l);
    });
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parser.push(decoder.decode(value, { stream: true }));
    }
    parser.flush();
  } catch {
    failed = !mine.signal.aborted;   // stopped by the user: go on with what was found
  } finally {
    running = null;
  }
  try {
    const outcome = await review(l, found);
    return outcome === 'none' && failed ? 'failed' : outcome;
  } catch {
    return 'failed';
  }
}

/** The review bar hands the decision to the conversation, which applies it and goes on. */
export const WEB_DECIDED_EVENT = 'inferalytics:web-decided';
export const decideWebValues = (values: WebValue[]) => window.dispatchEvent(new CustomEvent<WebValue[]>(WEB_DECIDED_EVENT, { detail: values }));
