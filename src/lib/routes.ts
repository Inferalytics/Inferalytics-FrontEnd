/**
 * The views of a workspace and the address each one lives on: /dashboard/<view>?batch=<id>.
 * Kept free of other imports so any module (stores, helpers, tests) can use it.
 */
export const ROUTE = {
  table: 'table',
  results: 'results',
  scenarios: 'scenarios',
  forecast: 'forecast',
  structure: 'structure',
  optimiser: 'optimiser',
  records: 'records',
  setup: 'setup',
} as const;
export type View = keyof typeof ROUTE;

/** Addresses used before the views were renamed. They still open the right view. */
export const LEGACY_TAB: Record<string, View> = {
  conversation: 'table',
  'world-model': 'results',
  workspace: 'results',
  learning: 'scenarios',
  dimensions: 'structure',
  'ecr-build': 'structure',
  'ecr-batch': 'structure',
  batch: 'records',
  'ips-engine': 'optimiser',
  blueprint: 'setup',
};

export const isView = (tab: string): tab is View => Object.prototype.hasOwnProperty.call(ROUTE, tab);

/** The view an address segment stands for, or null when it is not one. */
export function canonicalTab(tab?: string | null): View | null {
  if (!tab) return 'table';
  if (isView(tab)) return tab;
  return LEGACY_TAB[tab] ?? null;
}

/** The view the browser is on right now (for code that runs outside React). */
export const viewNow = (): View => canonicalTab(window.location.pathname.split('/')[2]) ?? 'table';

/** The address of a view of a workspace. */
export function viewPath(view: View, batch?: string | null, extra: Record<string, string> = {}): string {
  const q = new URLSearchParams();
  if (batch) q.set('batch', batch);
  Object.entries(extra).forEach(([k, v]) => q.set(k, v));
  const s = q.toString();
  return `/dashboard/${ROUTE[view]}${s ? `?${s}` : ''}`;
}
