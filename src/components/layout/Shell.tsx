import React, { useEffect, useRef, useState } from 'react';
import { useParams, useNavigate, useSearchParams, Navigate } from 'react-router-dom';
import { useStore } from '../../store/useStore';
import TopBar from './TopBar';
import ViewRail, { VIEW_OF_TAB, VIEWS } from './ViewRail';
import StatusPill from './StatusPill';
import { useUi } from '../../store/useUi';
import { MessageSquare } from 'lucide-react';
import LeftPanel from './LeftPanel';
import CenterPanel from './CenterPanel';
import api from '../../api';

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
  } = useStore();

  // ── Batch gate: redirect to /batch-select if no batch is active ──
  const [batchChecked, setBatchChecked] = useState(false);
  const [shouldRedirect, setShouldRedirect] = useState(false);

  // Tracks the last URL batch id this effect has already reconciled, so an
  // in-app switch (Header dropdown → setActiveBatch) isn't immediately fought
  // by this effect re-reading the not-yet-updated URL and reverting back.
  const lastSyncedUrlBatch = useRef<string | null>(null);

  useEffect(() => {
    const urlBatchId = searchParams.get('batch');

    if (urlBatchId && urlBatchId !== activeBatchId && urlBatchId !== lastSyncedUrlBatch.current) {
      lastSyncedUrlBatch.current = urlBatchId;
      setActiveBatch(urlBatchId);
      setBatchChecked(true);
      return;
    }

    if (activeBatchId) {
      lastSyncedUrlBatch.current = activeBatchId;
      setBatchChecked(true);
      return;
    }

    void (async () => {
      try {
        const session = await api.getBatchSession();
        if (session.active_batch) {
          setActiveBatch(session.active_batch.batch_id);
          setBatchChecked(true);
        } else {
          setShouldRedirect(true);
        }
      } catch {
        setShouldRedirect(true);
      }
    })();
  }, [activeBatchId, searchParams, setActiveBatch]);

  // The server keeps its own "active batch" that several endpoints read (scenario list,
  // forecasts, data retrieval). Opening a workspace from a link or a second tab leaves it
  // pointing elsewhere, so tell the server which workspace is open whenever that changes.
  const serverBatch = useRef<string | null>(null);
  useEffect(() => {
    if (!batchChecked || !activeBatchId || serverBatch.current === activeBatchId) return;
    serverBatch.current = activeBatchId;
    api.switchBatch(activeBatchId).catch(() => { serverBatch.current = null; });
  }, [activeBatchId, batchChecked]);

  // Keep URL query param synced whenever activeBatchId changes
  useEffect(() => {
    if (batchChecked && activeBatchId && searchParams.get('batch') !== activeBatchId) {
      setSearchParams(
        prev => {
          const newParams = new URLSearchParams(prev);
          newParams.set('batch', activeBatchId);
          return newParams;
        },
        { replace: true }
      );
    }
  }, [activeBatchId, batchChecked, searchParams, setSearchParams]);

  useEffect(() => {
    if (tab && routeTabMap[tab]) {
      setScreen(routeTabMap[tab]);
    }
  }, [tab, setScreen]);

  // Canonical redirection for nested views that have default subtabs
  useEffect(() => {
    if (!batchChecked) return;
    const batchQuery = activeBatchId ? `?batch=${activeBatchId}` : '';
    if (tab === 'blueprint' && !subtab) {
      navigate(`/dashboard/blueprint/general${batchQuery}`, { replace: true });
    } else if (tab === 'ecr-build' && !subtab) {
      navigate(`/dashboard/ecr-build/dimensions${batchQuery}`, { replace: true });
    } else if (tab === 'workspace' && !subtab) {
      navigate(`/dashboard/workspace/summary${batchQuery}`, { replace: true });
    }
  }, [tab, subtab, navigate, activeBatchId, batchChecked]);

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

  const viewId = VIEW_OF_TAB[tab ?? 'conversation'] ?? 'table';
  const view = VIEWS.find(v => v.id === viewId);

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
      {!focus && <TopBar />}

      <div className="flex flex-1 w-full min-h-0 overflow-hidden relative">
        {leftSidebarOpen && !focus && (
          <div onClick={() => setLeftSidebarOpen(false)} className="fixed inset-0 bg-ink/20 backdrop-blur-[1px] z-30 lg:hidden" />
        )}

        {!focus && <LeftPanel />}

        <main className="flex-1 min-w-0 flex flex-col sm:flex-row gap-2 sm:gap-2.5 p-2 sm:p-3">
          {!leftSidebarOpen && !focus && (
            <nav className="hidden lg:flex flex-col w-[64px] shrink-0 pt-[44px]" aria-label="Conversation">
              <div className="v-rail">
                <button className="v-ri" onClick={() => setLeftSidebarOpen(true)} title="Show conversation (Ctrl+.)" data-testid="chat-open">
                  <span className="ic"><MessageSquare />{busy && <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-sky" />}</span>
                  <span className="l">Chat</span>
                </button>
              </div>
            </nav>
          )}

          <div className="flex-1 min-w-0 min-h-0 flex flex-col">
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
