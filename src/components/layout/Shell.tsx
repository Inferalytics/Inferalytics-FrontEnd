import React, { useEffect, useRef, useState } from 'react';
import { useParams, useNavigate, useSearchParams, Navigate } from 'react-router-dom';
import { useStore } from '../../store/useStore';
import TopBar from './TopBar';
import ViewRail, { PAGE_TITLE, VIEW_OF_TAB, VIEWS } from './ViewRail';
import StatusPill from './StatusPill';
import { useUi } from '../../store/useUi';
import { MessageSquare } from 'lucide-react';
import { usePresence, useReopened } from '../../lib/motion';
import LeftPanel from './LeftPanel';
import CenterPanel from './CenterPanel';
import api from '../../api';
import { toast } from '../v4/Toast';

// Sync dictionary mapping nested route slugs to spec screens
const routeTabMap: Record<string, number> = {
  conversation: 1,
  dimensions: 2,
  scenarios: 3,
  // legacy backward compatibility routes
  blueprint: 2,
  'ecr-build': 2,
  'ecr-batch': 2,
  'ips-engine': 3,
  workspace: 3,
  forecast: 3,
  learning: 3,
  'world-model': 3,
};

const OLD_TAB: Record<string, string> = {
  blueprint: 'setup', 'ecr-build': 'dimensions', 'ecr-batch': 'dimensions', 'ips-engine': 'scenarios', workspace: 'world-model',
};

export default function Shell() {
  const { tab, subtab } = useParams<{ tab: string; subtab?: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const {
    setScreen,
    leftSidebarOpen,
    setLeftSidebarOpen,
    activeBatchId,
    setActiveBatch,
    syncBackendState,
    missingBatchId,
  } = useStore();

  // ── Batch gate: redirect to /batch-select if no batch is active ──
  const [batchChecked, setBatchChecked] = useState(false);
  const [shouldRedirect, setShouldRedirect] = useState(false);

  // The address and the store both name the workspace. Whichever changed last wins, and this one effect
  // brings the other in line: with two effects doing it, each undid the other and the screen flipped for ever.
  const lastUrlBatch = useRef<string | null>(null);
  const synced = useRef(false);

  useEffect(() => {
    const urlBatchId = searchParams.get('batch');
    const urlChanged = urlBatchId !== lastUrlBatch.current;
    lastUrlBatch.current = urlBatchId;
    // read now: an effect may run again before the new value has been rendered
    const active = useStore.getState().activeBatchId;

    if (urlBatchId && urlChanged && urlBatchId !== active) {
      synced.current = true;
      setActiveBatch(urlBatchId);   // also loads it
      setBatchChecked(true);
      return;
    }

    if (active) {
      // Reopened or reloaded: the saved copy shows at once, and the server's version replaces it
      if (!synced.current) void syncBackendState?.();
      synced.current = true;
      setBatchChecked(true);
      if (urlBatchId !== active) {
        setSearchParams(prev => { const next = new URLSearchParams(prev); next.set('batch', active); return next; }, { replace: true });
      }
      return;
    }

    // The link decides which workspace opens; only without one, ask for the last one used
    if (urlBatchId) return;

    let stale = false;
    void (async () => {
      const session = await api.getBatchSession().catch(() => null);
      if (stale || useStore.getState().activeBatchId) return;   // one was opened in the meantime
      if (session?.active_batch) {
        setActiveBatch(session.active_batch.batch_id);
        setBatchChecked(true);
      } else {
        setShouldRedirect(true);
      }
    })();
    return () => { stale = true; };
  }, [activeBatchId, searchParams, setSearchParams, setActiveBatch, syncBackendState]);

  // Another tab may have moved the server to its own workspace: move it back when this one is used again
  useEffect(() => {
    if (!batchChecked || !activeBatchId) return;
    const back = () => { if (document.visibilityState === 'visible') api.ensureBatch(activeBatchId).catch(() => { /* the next sync retries */ }); };
    window.addEventListener('focus', back);
    document.addEventListener('visibilitychange', back);
    return () => { window.removeEventListener('focus', back); document.removeEventListener('visibilitychange', back); };
  }, [activeBatchId, batchChecked]);

  // A link to a workspace that was deleted: say so and offer the ones that exist
  useEffect(() => {
    if (!missingBatchId || missingBatchId !== activeBatchId) return;
    toast('That workspace no longer exists. Pick another one.', { tone: 'err' });
    useStore.setState({ missingBatchId: null, activeBatchId: '', batches: useStore.getState().batches.filter(b => b.id !== missingBatchId) });
    navigate('/batch-select', { replace: true });
  }, [missingBatchId, activeBatchId, navigate]);

  useEffect(() => {
    if (tab && routeTabMap[tab]) {
      setScreen(routeTabMap[tab]);
    }
  }, [tab, setScreen]);

  // Old or mistyped addresses go to the view that replaced them
  useEffect(() => {
    if (!batchChecked || !tab) return;
    const to = OLD_TAB[tab] ?? (VIEW_OF_TAB[tab] ? null : 'conversation');
    if (!to) return;
    const query = new URLSearchParams(searchParams);
    if (activeBatchId) query.set('batch', activeBatchId);
    navigate(`/dashboard/${to}${query.size ? `?${query}` : ''}`, { replace: true });
  }, [tab, navigate, activeBatchId, batchChecked, searchParams]);

  // Close mobile drawers on mount and when navigating between tabs on small viewports
  useEffect(() => {
    const handleCheckMobile = () => {
      if (window.innerWidth < 1024) {
        setLeftSidebarOpen(false);
      }
    };
    handleCheckMobile();
  }, [tab, subtab, setLeftSidebarOpen]);

  // Keyboard: Ctrl/Cmd + . toggles the conversation, F toggles focus mode
  const { busy, focus, setFocus } = useUi();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
      if ((e.metaKey || e.ctrlKey) && e.key === '.') { e.preventDefault(); setLeftSidebarOpen(!useStore.getState().leftSidebarOpen); }
      else if (!typing && !e.metaKey && !e.ctrlKey && !e.altKey && (e.key === 'f' || e.key === 'F')) setFocus(!useUi.getState().focus);
      else if (e.key === 'Escape' && useUi.getState().focus && !typing) setFocus(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setLeftSidebarOpen, setFocus]);

  // The top bar and the Chat button slide out before they unmount
  const topBar = usePresence(!focus || null, 220);
  const topEntering = useReopened(!focus);
  const chatRail = usePresence((!leftSidebarOpen && !focus) || null, 240);

  const viewId = VIEW_OF_TAB[tab ?? 'conversation'] ?? 'table';
  const view = PAGE_TITLE[tab ?? ''] ?? VIEWS.find(v => v.id === viewId);

  // ── Conditional renders (after all hooks) ──
  if (shouldRedirect) {
    return <Navigate to="/batch-select" replace />;
  }

  if (!batchChecked) {
    return (
      <div className="flex items-center justify-center h-screen w-screen bg-page">
        <span className="v-spin" style={{ width: 28, height: 28, borderWidth: 3 }} />
      </div>
    );
  }

  return (
    <div className="flex flex-col h-screen w-full overflow-hidden bg-page">
      {topBar.shown && <div className={`v-topwrap ${topBar.closing ? 'closing' : topEntering ? 'entering' : ''}`}><TopBar /></div>}

      <div className="flex flex-1 w-full min-h-0 overflow-hidden relative">
        {leftSidebarOpen && !focus && (
          <div onClick={() => setLeftSidebarOpen(false)} className="fixed inset-0 bg-ink/20 backdrop-blur-[1px] z-30 lg:hidden" />
        )}

        <LeftPanel hidden={focus} />

        <main className="flex-1 min-w-0 flex flex-col sm:flex-row gap-2 sm:gap-2.5 p-2 sm:p-3">
          {chatRail.shown && (
            <nav inert={chatRail.closing} className={`v-crail ${chatRail.closing ? 'closing' : ''} hidden lg:flex flex-col w-[64px] shrink-0 pt-[44px]`} aria-label="Conversation" data-tip-side="right">
              <div className="v-rail">
                <button className="v-ri" onClick={() => setLeftSidebarOpen(true)} title="Show conversation (Ctrl+.)" data-testid="chat-open">
                  <span className="ic"><MessageSquare />{busy && <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-sky" />}</span>
                  <span className="l">Chat</span>
                </button>
              </div>
            </nav>
          )}

          <div className={`flex-1 min-w-0 min-h-0 flex flex-col transition-[padding] duration-200 motion-reduce:transition-none ${!leftSidebarOpen && !focus ? 'pb-[calc(var(--float-base,46px)+14px)]' : ''}`}>
            {!focus && (
              <div className="h-11 shrink-0 flex items-center gap-2 pb-2">
                <StatusPill busy={busy} />
                {view && <span className="hidden md:inline text-[13px] text-faint truncate">{view.label} · {view.hint}</span>}
              </div>
            )}
            <div className="flex-1 min-h-0 v-sheet overflow-hidden flex flex-col" style={{ containerType: 'inline-size' }}>
              <CenterPanel />
            </div>
          </div>

          <div className={focus ? '' : 'sm:pt-[44px]'}>
            <ViewRail focus={focus} onFocus={() => setFocus(!focus)} />
          </div>
        </main>
      </div>
    </div>
  );
}
