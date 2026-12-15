import { useCallback } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useStore } from '../store/useStore';
import { useUi } from '../store/useUi';
import { ROUTE, canonicalTab, type View } from './routes';
export { ROUTE, LEGACY_TAB, canonicalTab, viewNow, viewPath, type View } from './routes';

/** The view of the open workspace, from the address (old addresses included). */
export function useTab(): View {
  const { tab } = useParams<{ tab: string }>();
  return canonicalTab(tab) ?? 'table';
}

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
