import React, { useEffect, useRef, useState } from 'react';
import { useParams, useNavigate, useSearchParams, Navigate } from 'react-router-dom';
import { useStore } from '../../store/useStore';
import TopBar from './TopBar';
import AppSidebar from './AppSidebar';
import { updateWorkspaceMeta } from '../../lib/workspaceMeta';
import { useWorkspaceProgress } from './useWorkspaceProgress';
import ViewRail, { PAGE_TITLE, VIEWS } from './ViewRail';
import { canonicalTab, viewPath } from '../../lib/links';
import StatusPill, { useWorkspacePhase } from './StatusPill';
import StepBar from './StepBar';
import { useUi } from '../../store/useUi';
import { MessageSquare } from 'lucide-react';
import { usePresence, useReopened } from '../../lib/motion';
import LeftPanel from './LeftPanel';
import CenterPanel from './CenterPanel';
import api from '../../api';
import { toast } from '../v4/Toast';

// The older numbered screens some panels still read: 1 the table, 2 the structure, 3 everything after
const SCREEN_OF: Record<string, number> = { table: 1, structure: 2, setup: 2, records: 2, optimiser: 3, results: 3, scenarios: 3, forecast: 3 };

export default function Shell() {
  const { tab: rawTab, subtab } = useParams<{ tab: string; subtab?: string }>();
  // the view this address stands for; older addresses are redirected to their new form below
  const tab = canonicalTab(rawTab) ?? 'table';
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

  useEffect(() => { setScreen(SCREEN_OF[tab] ?? 1); }, [tab, setScreen]);

  // Old or mistyped addresses go to the view that replaced them, keeping the rest of the address
  useEffect(() => {
    if (!batchChecked || rawTab === tab) return;
    const extra = Object.fromEntries([...searchParams].filter(([k]) => k !== 'batch'));
    navigate(viewPath(tab, activeBatchId || searchParams.get('batch'), extra), { replace: true });
  }, [rawTab, tab, navigate, activeBatchId, batchChecked, searchParams]);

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

  // Remember, per workspace, when it was opened, the view it was left on and how far it got,
  // so the sidebar can show its progress and reopening it resumes where you were
  const pipelinePhase = useWorkspacePhase(busy);
  const { scenarioCount } = useWorkspaceProgress();
  useEffect(() => {
    if (!batchChecked || !activeBatchId) return;
    updateWorkspaceMeta(activeBatchId, { lastOpened: Date.now() });
  }, [batchChecked, activeBatchId]);
  useEffect(() => {
    if (!batchChecked || !activeBatchId || rawTab !== tab) return;
    updateWorkspaceMeta(activeBatchId, { view: tab });
  }, [batchChecked, activeBatchId, tab, rawTab]);
  useEffect(() => {
    if (!batchChecked || !activeBatchId || pipelinePhase === 'idle') return;
    updateWorkspaceMeta(activeBatchId, { phase: pipelinePhase, scenarios: scenarioCount });
  }, [batchChecked, activeBatchId, pipelinePhase, scenarioCount]);

  const view = PAGE_TITLE[tab] ?? VIEWS.find(v => v.id === tab);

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
    <div className="flex h-screen w-full overflow-hidden bg-page">
    {!focus && <AppSidebar />}
    <div className="flex flex-col flex-1 min-w-0 h-full overflow-hidden">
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
                <StepBar busy={busy} />
                <StatusPill busy={busy} />
                {view && tab !== 'table' && <span className="hidden md:inline text-[13px] text-faint truncate">{view.label} · {view.hint}</span>}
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
    </div>
  );
}
