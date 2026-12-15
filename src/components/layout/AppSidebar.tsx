import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useUser } from '@clerk/clerk-react';
import { Plus, Search, PanelLeftClose, PanelLeftOpen, MoreHorizontal, Trash2, X } from 'lucide-react';
import { useStore } from '../../store/useStore';
import { useUi } from '../../store/useUi';
import { Menu, Dialog } from '../v4/Menu';
import { toast } from '../v4/Toast';
import { AccountMenu } from './TopBar';
import {
  useWorkspaceMetas, workspaceHref, progressLabel, timeAgo, forgetWorkspaceMeta, FOCUS_START_EVENT, NEW_WORKSPACE_PATH, type WorkspaceMeta,
} from '../../lib/workspaceMeta';

type Item = { id: string; name: string; createdAt?: string; meta: WorkspaceMeta; at: number };

// The workspaces sidebar and the conversation both sit on the left. Below this width, with the
// conversation open, the sidebar keeps to icons so the page keeps its room.
const ROOMY = '(min-width: 1600px)';
const subscribeRoomy = (cb: () => void) => { const m = window.matchMedia(ROOMY); m.addEventListener('change', cb); return () => m.removeEventListener('change', cb); };
const isRoomy = () => window.matchMedia(ROOMY).matches;

const DAY = 86_400_000;
function groupOf(at: number): string {
  if (!at) return 'Older';
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const t = today.getTime();
  if (at >= t) return 'Today';
  if (at >= t - DAY) return 'Yesterday';
  if (at >= t - 7 * DAY) return 'Previous 7 days';
  if (at >= t - 30 * DAY) return 'Previous 30 days';
  return 'Older';
}
const GROUPS = ['Today', 'Yesterday', 'Previous 7 days', 'Previous 30 days', 'Older'];

const TONE: Record<string, string> = { ok: 'var(--ok)', work: 'var(--blue)', wait: '#E0A23A', idle: '#C3CBDA' };

/** Initial on a colour picked from the name, for the icon-only sidebar. */
function Avatar({ name }: { name: string }) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const hue = [212, 168, 262, 28, 336, 190][h % 6];
  return (
    <span className="v-nav-av" style={{ background: `hsl(${hue} 70% 94%)`, color: `hsl(${hue} 55% 36%)` }}>
      {(name.trim()[0] || '?').toUpperCase()}
    </span>
  );
}

/**
 * Workspaces sidebar: start a new workspace, find one, and pick up where you left off.
 * Full width or icons only on large screens; a drawer on small ones.
 */
export default function AppSidebar() {
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const { isLoaded } = useUser();
  const { batches, activeBatchId, fetchBatchesFromApi, deleteBatchApi } = useStore();
  const { navExpanded, setNavExpanded, navDrawer, setNavDrawer, navPeek, setNavPeek } = useUi();
  const chatOpen = useStore(s => s.leftSidebarOpen);
  const focus = useUi(s => s.focus);
  const roomy = useSyncExternalStore(subscribeRoomy, isRoomy);
  const metas = useWorkspaceMetas();
  const inWorkspace = pathname.startsWith('/dashboard');
  const currentId = inWorkspace ? activeBatchId : null;

  const [loaded, setLoaded] = useState(batches.length > 0);
  useEffect(() => {
    if (!isLoaded) return;
    let live = true;
    void Promise.resolve(fetchBatchesFromApi?.()).finally(() => { if (live) setLoaded(true); });
    return () => { live = false; };
  }, [isLoaded, fetchBatchesFromApi]);

  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const [toDelete, setToDelete] = useState<{ id: string; name: string } | null>(null);
  const [deleting, setDeleting] = useState(false);

  // With the conversation open on a smaller screen the sidebar keeps to icons; opening it then
  // lays it over the conversation instead of squeezing the page
  const crowded = pathname.startsWith('/dashboard') && chatOpen && !focus && !roomy;
  const peek = crowded && navPeek && !navDrawer;
  // in the drawer the sidebar is always full width
  const wide = navDrawer || peek || (navExpanded && !crowded);

  const items: Item[] = useMemo(() => {
    const q = query.trim().toLowerCase();
    return batches
      .filter(b => !q || b.name.toLowerCase().includes(q))
      .map(b => {
        const meta = metas[b.id] || {};
        const created = b.createdAt ? Date.parse(b.createdAt) : 0;
        return { id: b.id, name: b.name, createdAt: b.createdAt, meta, at: meta.lastOpened || created || 0 };
      })
      .sort((a, b) => b.at - a.at);
  }, [batches, metas, query]);

  const grouped = useMemo(() => {
    const m = new Map<string, Item[]>();
    items.forEach(it => { const g = groupOf(it.at); m.set(g, [...(m.get(g) ?? []), it]); });
    return GROUPS.filter(g => m.has(g)).map(g => [g, m.get(g)!] as const);
  }, [items]);

  // Floating parts of the page (message box, toasts) centre on what is left beside the sidebar
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--nav-w', navExpanded && !crowded ? '256px' : '60px');
    return () => { root.style.setProperty('--nav-w', '0px'); };
  }, [navExpanded, crowded]);

  // the sidebar laid over the conversation closes on Escape, a click outside, or when the room comes back
  const asideRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!peek) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setNavPeek(false); };
    const onDown = (e: PointerEvent) => { if (!asideRef.current?.contains(e.target as Node) && !(e.target as Element).closest?.('.v-pop, .v-dlg')) setNavPeek(false); };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown, true);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('pointerdown', onDown, true); };
  }, [peek, setNavPeek]);
  useEffect(() => { if (!crowded) setNavPeek(false); }, [crowded, setNavPeek]);

  // close the drawer when the page changes
  useEffect(() => { setNavDrawer(false); setNavPeek(false); }, [pathname, setNavDrawer, setNavPeek]);

  const open = (id: string) => {
    setNavDrawer(false);
    setNavPeek(false);
    if (id === currentId) return;
    navigate(workspaceHref(id));
  };

  const newWorkspace = () => {
    setNavDrawer(false);
    if (pathname !== '/batch-select' || !new URLSearchParams(search).has('new')) navigate(NEW_WORKSPACE_PATH);
    requestAnimationFrame(() => window.dispatchEvent(new CustomEvent(FOCUS_START_EVENT)));
  };

  const confirmDelete = async () => {
    if (!toDelete || !deleteBatchApi) return;
    setDeleting(true);
    try {
      const gone = toDelete;
      const ok = await deleteBatchApi(gone.id);
      forgetWorkspaceMeta(gone.id);
      setToDelete(null);
      toast(ok ? `Deleted “${gone.name}”` : `The server could not delete “${gone.name}”. It may come back when you reload.`, { tone: ok ? 'ok' : 'err' });
      if (gone.id === currentId) navigate('/batch-select');
    } finally { setDeleting(false); }
  };

  const toggle = () => {
    if (crowded) setNavPeek(!peek);
    else setNavExpanded(!navExpanded);
  };
  const shownOpen = crowded ? peek : navExpanded;

  const expandAndSearch = () => {
    if (crowded) setNavPeek(true); else setNavExpanded(true);
    requestAnimationFrame(() => searchRef.current?.focus());
  };

  return (
    <>
      {navDrawer && <div className="v-scrim lg:hidden" style={{ zIndex: 55 }} onClick={() => setNavDrawer(false)} />}
      {/* keeps the icon column's place while the sidebar is laid over the conversation */}
      {peek && <div className="v-nav-spacer" aria-hidden />}
      <aside
        ref={asideRef}
        className={`v-nav ${wide ? 'wide' : 'slim'} ${navDrawer ? 'drawer' : ''} ${peek ? 'peek' : ''}`}
        aria-label="Workspaces"
        data-testid="app-sidebar"
      >
        {/* Brand + collapse */}
        <div className="v-nav-head">
          {wide
            ? <button className="v-nav-logo" onClick={() => navigate('/batch-select')} title="Home"><img src="/brand/inferalytics-logo-full.svg" alt="Inferalytics" /></button>
            : <button className="v-nav-logo slim" onClick={() => navigate('/batch-select')} title="Home" data-tip-side="right"><img src="/brand/inferalytics-icon.svg" alt="Inferalytics" /></button>}
          {navDrawer ? (
            <button className="v-ib sm ml-auto" onClick={() => setNavDrawer(false)} aria-label="Close sidebar"><X /></button>
          ) : (
            <button
              className={`v-ib sm ${wide ? 'ml-auto' : ''}`}
              onClick={toggle}
              title={shownOpen ? 'Collapse sidebar' : crowded ? 'Show workspaces' : 'Expand sidebar'}
              data-tip-side="right"
              aria-label={shownOpen ? 'Collapse sidebar' : 'Expand sidebar'}
              aria-expanded={shownOpen}
              data-testid="nav-toggle"
            >
              {shownOpen ? <PanelLeftClose /> : <PanelLeftOpen />}
            </button>
          )}
        </div>

        {/* Actions */}
        <div className="v-nav-actions">
          <button className="v-nav-new" onClick={newWorkspace} title={wide ? undefined : 'New workspace'} data-tip-side="right" data-testid="nav-new">
            <Plus /><span className="l">New workspace</span>
          </button>
          {wide ? (
            <div className="relative">
              <Search className="absolute left-2.5 top-[9px] h-4 w-4 text-faint pointer-events-none" />
              <input
                ref={searchRef}
                className="v-input pl-8 h-[34px]"
                placeholder="Search workspaces"
                value={query}
                onChange={e => setQuery(e.target.value)}
                onKeyDown={e => { if (e.key === 'Escape') setQuery(''); }}
                aria-label="Search workspaces"
                data-testid="nav-search"
              />
            </div>
          ) : (
            <button className="v-nav-item icon" onClick={expandAndSearch} title="Search workspaces" data-tip-side="right" aria-label="Search workspaces">
              <Search />
            </button>
          )}
        </div>

        {/* Recent workspaces */}
        <div className="v-nav-list custom-scrollbar" data-testid="nav-list">
          {wide && !loaded && batches.length === 0 && (
            <div className="px-3 py-2 text-[12.5px] text-faint flex items-center gap-2"><span className="v-spin" />Loading workspaces…</div>
          )}
          {wide && loaded && items.length === 0 && (
            <div className="px-3 py-2 text-[12.5px] text-faint">{query ? 'No workspaces match.' : 'Your workspaces will appear here.'}</div>
          )}

          {wide
            ? grouped.map(([g, list]) => (
                <div key={g} className="v-nav-group">
                  <div className="v-nav-gh">{g}</div>
                  {list.map(it => {
                    const p = progressLabel(it.meta);
                    const cur = it.id === currentId;
                    return (
                      <div key={it.id} className={`v-nav-ws group ${cur ? 'on' : ''}`}>
                        <button className="main" onClick={() => open(it.id)} aria-current={cur ? 'page' : undefined} data-testid="nav-ws">
                          <span className="top">
                            <span className="nm">{it.name}</span>
                            {it.meta.lastOpened ? <span className="when">{timeAgo(it.meta.lastOpened)}</span> : null}
                          </span>
                          <span className="st">
                            <i style={{ background: TONE[p.tone] }} />
                            <span className="truncate">{p.text}</span>
                          </span>
                        </button>
                        <Menu
                          align="left"
                          width={220}
                          trigger={({ toggle, open: isOpen }) => (
                            <button className={`v-ib sm more ${isOpen ? 'on' : ''}`} onClick={toggle} aria-label={`Actions for ${it.name}`} title="More">
                              <MoreHorizontal />
                            </button>
                          )}
                        >
                          {close => (
                            <div>
                              <button className="v-mi" onClick={() => { close(); open(it.id); }}>Open</button>
                              <div className="v-msep" />
                              <button className="v-mi danger" onClick={() => { close(); setToDelete({ id: it.id, name: it.name }); }}><Trash2 />Delete workspace</button>
                            </div>
                          )}
                        </Menu>
                      </div>
                    );
                  })}
                </div>
              ))
            : items.slice(0, 8).map(it => (
                <button
                  key={it.id}
                  className={`v-nav-item av ${it.id === currentId ? 'on' : ''}`}
                  onClick={() => open(it.id)}
                  title={`${it.name} · ${progressLabel(it.meta).text}`}
                  data-tip-side="right"
                  data-testid="nav-ws"
                >
                  <Avatar name={it.name} />
                </button>
              ))}
        </div>

        {/* Account */}
        <div className="v-nav-foot">
          <AccountMenu variant={wide ? 'row' : 'avatar'} placement="up" />
        </div>
      </aside>

      <Dialog open={!!toDelete} onClose={() => setToDelete(null)}>
        <h3>Delete “{toDelete?.name}”?</h3>
        <p>The workspace, its table, scenarios and conversation are removed for good.</p>
        <div className="da">
          <button className="v-btn sec" onClick={() => setToDelete(null)}>Cancel</button>
          <button className="v-btn danger" onClick={() => void confirmDelete()} disabled={deleting}>{deleting ? <span className="v-spin" /> : 'Delete workspace'}</button>
        </div>
      </Dialog>
    </>
  );
}
