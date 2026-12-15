import { canonicalTab, viewPath, type View } from './routes';
import { useSyncExternalStore } from 'react';
import type { PipelinePhase } from '../types';

/**
 * What this device remembers about each workspace, so the sidebar can say where each one
 * stands and opening one returns to the view you were last on. The server only keeps the
 * name and creation date.
 */
export interface WorkspaceMeta {
  lastOpened?: number;     // ms since epoch
  view?: View;             // the view it was left on, e.g. 'results'
  /** @deprecated older saves: the address segment, where 'scenarios' meant the optimiser */
  lastView?: string;
  phase?: PipelinePhase;
  scenarios?: number;
}

/** The screen for starting a new workspace (the question box). Home is /batch-select. */
export const NEW_WORKSPACE_PATH = '/batch-select?new=1';

/** Asks the start screen to focus its question box (it may already be open). */
export const FOCUS_START_EVENT = 'inferalytics:focus-start';

const KEY = 'inferalytics-ws-meta';
const EVENT = 'inferalytics:ws-meta';

let cache: Record<string, WorkspaceMeta> | null = null;

function read(): Record<string, WorkspaceMeta> {
  if (cache) return cache;
  try { cache = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { cache = {}; }
  return cache!;
}

export function getWorkspaceMeta(id: string | null | undefined): WorkspaceMeta {
  return (id && read()[id]) || {};
}

export function updateWorkspaceMeta(id: string, patch: Partial<WorkspaceMeta>) {
  if (!id) return;
  const all = read();
  const prev = all[id] || {};
  const next = { ...prev, ...patch };
  if (JSON.stringify(prev) === JSON.stringify(next)) return;
  cache = { ...all, [id]: next };
  try { localStorage.setItem(KEY, JSON.stringify(cache)); } catch { /* storage full or blocked */ }
  window.dispatchEvent(new Event(EVENT));
}

export function forgetWorkspaceMeta(id: string) {
  const all = read();
  if (!all[id]) return;
  const rest = { ...all };
  delete rest[id];
  cache = rest;
  try { localStorage.setItem(KEY, JSON.stringify(cache)); } catch { /* ignore */ }
  window.dispatchEvent(new Event(EVENT));
}

const subscribe = (fn: () => void) => {
  const onStorage = (e: StorageEvent) => { if (e.key === KEY) { cache = null; fn(); } };
  window.addEventListener(EVENT, fn);
  window.addEventListener('storage', onStorage);   // other tabs
  return () => { window.removeEventListener(EVENT, fn); window.removeEventListener('storage', onStorage); };
};

/** All workspace records; re-renders when any changes (in this tab or another). */
export function useWorkspaceMetas(): Record<string, WorkspaceMeta> {
  return useSyncExternalStore(subscribe, read, read);
}

/** Address that resumes a workspace on the view it was last left on. */
export function workspaceHref(id: string): string {
  const m = getWorkspaceMeta(id);
  const legacy = m.lastView === 'scenarios' ? 'optimiser' : canonicalTab(m.lastView);
  return viewPath(m.view ?? legacy ?? 'table', id);
}

/** Plain-language state of a workspace, for lists. */
export function progressLabel(m: WorkspaceMeta): { text: string; tone: 'idle' | 'work' | 'wait' | 'ok' } {
  switch (m.phase) {
    case 'result': return { text: m.scenarios ? `Model ready · ${m.scenarios} scenario${m.scenarios === 1 ? '' : 's'}` : 'Model ready', tone: 'ok' };
    case 'optimise': return { text: 'Building the model', tone: 'work' };
    case 'configure': return { text: 'Ready to set a goal', tone: 'work' };
    case 'prepare': return { text: 'Preparing the data', tone: 'work' };
    case 'data': return { text: 'Waiting for data', tone: 'wait' };
    case 'design': return { text: 'Designing the table', tone: 'work' };
    default: return { text: m.lastOpened ? 'Not started' : 'Not opened on this device', tone: 'idle' };
  }
}

/** "just now", "3h ago", "Yesterday", "12 Dec". */
export function timeAgo(ms?: number): string {
  if (!ms) return '';
  const s = (Date.now() - ms) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 172800) return 'Yesterday';
  return new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}
