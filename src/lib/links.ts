import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useStore } from '../store/useStore';
import { useUi } from '../store/useUi';

/** The app's views and the route each one lives on. */
export const ROUTE = {
  table: 'conversation',
  results: 'world-model',
  scenarios: 'learning',
  forecast: 'forecast',
  structure: 'dimensions',
  optimiser: 'scenarios',
  records: 'batch',
  setup: 'setup',
} as const;
export type View = keyof typeof ROUTE;

/** Go to another view of the open workspace, optionally to one scenario or one row in it. */
export function useGo() {
  const navigate = useNavigate();
  const batch = useStore(s => s.activeBatchId);
  return useCallback((view: View, params: { scenario?: string | number; row?: string } = {}) => {
    const q = new URLSearchParams();
    if (batch) q.set('batch', batch);
    if (params.scenario !== undefined) q.set('scenario', String(params.scenario));
    if (params.row) q.set('row', params.row);
    if (view === 'table') useStore.getState().setTableWorkspaceViewMode('grid');
    const query = q.toString();
    navigate(`/dashboard/${ROUTE[view]}${query ? `?${query}` : ''}`);
  }, [navigate, batch]);
}

/** Send a message to the advisor as if the user had typed it. */
export const tell = (message: string) => {
  useUi.getState().setFocus(false);   // focus mode hides the place where the answer appears
  window.dispatchEvent(new CustomEvent('advisor-send-message', { detail: message }));
};

/** Open the conversation's file picker, so every upload goes through the same steps. */
export const PICK_FILE_EVENT = 'inferalytics:pick-file';
export const pickFile = () => window.dispatchEvent(new CustomEvent(PICK_FILE_EVENT));

/** Reopen the question where the values of an approved table come from. */
export const CHOOSE_DATA_EVENT = 'inferalytics:choose-data';
export const chooseData = () => window.dispatchEvent(new CustomEvent(CHOOSE_DATA_EVENT));
