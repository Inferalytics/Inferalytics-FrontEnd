import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useClerk, useUser } from '@clerk/clerk-react';
import {
  ChevronDown, Check, Plus, Search, Trash2, MoreHorizontal, Cpu, SlidersHorizontal, Database,
  LayoutGrid, LogOut, UserRound, RotateCcw, PanelLeft,
} from 'lucide-react';
import { useStore } from '../../store/useStore';
import api from '../../api';
import type { ModelType, OptimizationEngineModel } from '../../types';
import { Menu, Dialog } from '../v4/Menu';

const DEFAULT_MODELS: { value: ModelType; label: string; desc: string }[] = [
  { value: 'auto', label: 'Automatic (recommended)', desc: 'Forecasts use smoothing; goals use the optimiser' },
  { value: 'Holt-Winters', label: 'Forecasting: Holt-Winters', desc: 'Continues trends and seasons' },
  { value: 'Newton-Raphson', label: 'Optimising: Newton-Raphson', desc: 'Finds values that reach the goal exactly' },
];

const toModelType = (m: OptimizationEngineModel): ModelType =>
  m.id === 'newton_raphson' || m.name.includes('Newton') ? 'Newton-Raphson'
    : m.id === 'holt_winters' || m.name.includes('Holt') ? 'Holt-Winters'
    : m.id === 'monte_carlo' || m.name.includes('Monte') ? 'Monte Carlo'
    : 'auto';

// The batch model endpoint accepts exactly: newton-raphson | holt-winters | auto-select
const toModelId = (m: ModelType) =>
  m === 'Newton-Raphson' ? 'newton-raphson' : m === 'Holt-Winters' ? 'holt-winters' : 'auto-select';
const fromModelId = (id?: string | null): ModelType => {
  const k = (id ?? '').replace(/_/g, '-');
  return k === 'newton-raphson' ? 'Newton-Raphson' : k === 'holt-winters' ? 'Holt-Winters' : 'auto';
};

export const RESET_CONVERSATION_EVENT = 'inferalytics:reset-conversation';
/** detail: string, put into the chat box (the chat opens if it was hidden) */
export const PREFILL_COMPOSER_EVENT = 'inferalytics:prefill-composer';

export default function TopBar() {
  const navigate = useNavigate();
  const {
    batches, activeBatchId, model, setModel, fetchBatchesFromApi, createBatchApi, switchBatchApi, deleteBatchApi,
    leftSidebarOpen, setLeftSidebarOpen,
  } = useStore();
  const { isLoaded } = useUser();

  useEffect(() => { if (isLoaded) void fetchBatchesFromApi?.(); }, [isLoaded, fetchBatchesFromApi]);

  // Engine: the selected method is stored per workspace on the backend
  useEffect(() => {
    if (!activeBatchId) return;
    void (async () => {
      try {
        const res = await api.getBatchModel(activeBatchId);
        if (res?.model_id) {
          setModel(fromModelId(res.model_id));
        }
      } catch { /* backend keeps the default */ }
    })();
  }, [activeBatchId, setModel]);

  const [models, setModels] = useState(DEFAULT_MODELS);
  const loadModels = async () => {
    try {
      const res = await api.listModels();
      const list = res?.data?.models ?? [];
      if (list.length) {
        const mapped = list.map(m => ({ value: toModelType(m), label: m.name.split('(')[0].trim(), desc: m.use_case || m.type || '' }));
        const withAuto = mapped.some(m => m.value === 'auto') ? mapped : [DEFAULT_MODELS[0], ...mapped];
        // only engines a workspace can be pinned to (see toModelId)
        setModels(withAuto.filter((m, i, a) => m.value !== 'Monte Carlo' && a.findIndex(x => x.value === m.value) === i));
      }
    } catch { /* keep defaults */ }
  };

  const active = batches.find(b => b.id === activeBatchId);
  const [query, setQuery] = useState('');
  const shown = useMemo(
    () => batches.filter(b => b.name.toLowerCase().includes(query.trim().toLowerCase())),
    [batches, query],
  );

  const [creating, setCreating] = useState(false);
  const [wsOpen, setWsOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);
  const [toDelete, setToDelete] = useState<{ id: string; name: string } | null>(null);

  const openWorkspace = async (id: string) => {
    if (switchBatchApi) await switchBatchApi(id);
    navigate(`/dashboard/conversation?batch=${id}`);
  };

  const createWorkspace = async () => {
    const name = newName.trim();
    if (!name || !createBatchApi) return;
    setBusy(true);
    try {
      const id = await createBatchApi(name);
      setCreating(false); setNewName(''); setWsOpen(false);
      navigate(`/dashboard/conversation?batch=${id}`);
    } finally { setBusy(false); }
  };

  const confirmDelete = async () => {
    if (!toDelete || !deleteBatchApi) return;
    setBusy(true);
    try {
      await deleteBatchApi(toDelete.id);
      const wasActive = toDelete.id === activeBatchId;
      setToDelete(null);
      if (wasActive) navigate('/batch-select');
    } finally { setBusy(false); }
  };

  return (
    <header className="h-[52px] shrink-0 bg-white border-b border-line flex items-center justify-between px-3 gap-3 relative z-50">
      <div className="flex items-center gap-1 min-w-0">
        <button
          className="w-[30px] h-[30px] grid place-items-center rounded-md mr-1 transition-transform hover:-rotate-6 hover:scale-105"
          onClick={() => navigate('/batch-select')}
          aria-label="Home"
          title="Home"
        >
          <img src="/brand/inferalytics-icon.svg" alt="" className="w-[22px] h-[22px]" />
        </button>

        <button
          className={`v-ib sm lg:hidden ${leftSidebarOpen ? 'on' : ''}`}
          onClick={() => setLeftSidebarOpen(!leftSidebarOpen)}
          aria-label="Toggle conversation"
        >
          <PanelLeft />
        </button>

        <Menu
          width={300}
          open={wsOpen}
          onOpenChange={setWsOpen}
          trigger={({ toggle, open }) => (
            <button
              onClick={() => { toggle(); setCreating(false); setQuery(''); }}
              aria-haspopup="menu"
              aria-expanded={open}
              data-testid="ws-menu"
              className="flex items-center gap-1.5 h-8 px-2.5 rounded-md font-semibold text-[14px] text-ink hover:bg-line2 max-w-[min(340px,calc(100vw-150px))] transition-colors"
            >
              <span className="truncate">{active?.name ?? <span className="inline-block w-28 h-3 rounded bg-line2 align-middle" />}</span>
              <ChevronDown className="h-4 w-4 text-faint shrink-0" />
            </button>
          )}
        >
          {(close) => (
            <div>
              <div className="v-mh">Workspaces</div>
              {batches.length > 5 && (
                <div className="px-1.5 pb-1.5 relative">
                  <Search className="absolute left-4 top-[9px] h-3.5 w-3.5 text-faint" />
                  <input className="v-input pl-8 h-8" placeholder="Search workspaces" value={query} onChange={e => setQuery(e.target.value)} autoFocus />
                </div>
              )}
              <div className="max-h-[280px] overflow-y-auto custom-scrollbar">
                {shown.map(b => {
                  const cur = b.id === activeBatchId;
                  return (
                    <div key={b.id} className={`group flex items-center rounded-md ${cur ? 'bg-tint' : 'hover:bg-page'}`}>
                      <button className="flex-1 min-w-0 text-left px-2.5 py-2 text-[13.5px] text-ink flex items-center gap-2" onClick={() => { close(); void openWorkspace(b.id); }}>
                        <span className={`truncate ${cur ? 'font-semibold' : ''}`}>{b.name}</span>
                        {cur && <Check className="h-4 w-4 text-btn shrink-0 ml-auto" />}
                      </button>
                      <button
                        className="v-ib sm opacity-0 group-hover:opacity-100 focus:opacity-100 mr-1"
                        title={`Delete ${b.name}`}
                        aria-label={`Delete ${b.name}`}
                        onClick={() => { close(); setToDelete({ id: b.id, name: b.name }); }}
                      >
                        <Trash2 />
                      </button>
                    </div>
                  );
                })}
                {shown.length === 0 && <div className="px-2.5 py-2 text-[13px] text-faint">No workspaces match.</div>}
              </div>
              <div className="v-msep" />
              {creating ? (
                <form className="flex gap-1.5 p-1.5" onSubmit={e => { e.preventDefault(); void createWorkspace(); }}>
                  <input className="v-input h-8" autoFocus placeholder="Workspace name" value={newName} onChange={e => setNewName(e.target.value)} />
                  <button className="v-btn primary sm" disabled={!newName.trim() || busy}>{busy ? <span className="v-spin" /> : 'Create'}</button>
                </form>
              ) : (
                <button className="v-mi" onClick={() => setCreating(true)}><Plus />New workspace</button>
              )}
              <button className="v-mi" onClick={() => { close(); navigate('/batch-select'); }}><LayoutGrid />All workspaces and templates</button>
            </div>
          )}
        </Menu>
      </div>

      <div className="flex items-center gap-1.5">
        <Menu
          align="right"
          width={300}
          trigger={({ toggle, open }) => (
            <button className={`v-ib ${open ? 'on' : ''}`} onClick={() => { if (!open) void loadModels(); toggle(); }} aria-label="More" title="More" data-testid="more-menu">
              <MoreHorizontal />
            </button>
          )}
        >
          {(close) => (
            <div>
              <div className="v-mh">Method</div>
              {models.map(m => (
                <button
                  key={m.value}
                  className={`v-mi ${m.value === model ? 'on' : ''}`}
                  onClick={async () => {
                    setModel(m.value);
                    close();
                    if (activeBatchId) { try { await api.setBatchModel(activeBatchId, toModelId(m.value)); } catch { /* ignore */ } }
                  }}
                >
                  <Cpu />
                  <span className="min-w-0"><span className="block font-medium">{m.label}</span>{m.desc && <span className="ms">{m.desc}</span>}</span>
                  {m.value === model && <Check className="ck" />}
                </button>
              ))}
              <div className="v-msep" />
              <button className="v-mi" onClick={() => { close(); navigate(`/dashboard/setup${activeBatchId ? `?batch=${activeBatchId}` : ''}`); }}>
                <SlidersHorizontal /><span>Model setup<span className="ms">Target metric, horizon, segments</span></span>
              </button>
              <button className="v-mi" onClick={() => { close(); navigate(`/dashboard/batch${activeBatchId ? `?batch=${activeBatchId}` : ''}`); }}>
                <Database /><span>Uploaded records<span className="ms">Rows received from your files</span></span>
              </button>
              <div className="v-msep" />
              <button className="v-mi danger" onClick={() => { close(); window.dispatchEvent(new CustomEvent(RESET_CONVERSATION_EVENT)); }}>
                <RotateCcw />Clear conversation
              </button>
            </div>
          )}
        </Menu>

        <AccountMenu />
      </div>

      <Dialog open={!!toDelete} onClose={() => setToDelete(null)}>
        <h3>Delete “{toDelete?.name}”?</h3>
        <p>The workspace, its table, scenarios and conversation are removed for good.</p>
        <div className="da">
          <button className="v-btn sec" onClick={() => setToDelete(null)}>Cancel</button>
          <button className="v-btn danger" onClick={() => void confirmDelete()} disabled={busy}>{busy ? <span className="v-spin" /> : 'Delete workspace'}</button>
        </div>
      </Dialog>
    </header>
  );
}

/** Avatar with account actions (Clerk). Used by the workspace top bar and the start screen. */
export function AccountMenu() {
  const { user } = useUser();
  const clerk = useClerk();
  const initials = ((user?.firstName?.[0] ?? '') + (user?.lastName?.[0] ?? '')).toUpperCase()
    || (user?.primaryEmailAddress?.emailAddress?.[0] ?? 'U').toUpperCase();
  return (
    <Menu
      align="right"
      width={250}
      trigger={({ toggle }) => (
        <button
          onClick={toggle}
          aria-label="Account"
          data-testid="account-menu"
          className="w-[30px] h-[30px] rounded-full text-white text-[12px] font-bold grid place-items-center ml-1 overflow-hidden"
          style={{ background: 'linear-gradient(135deg, var(--navy), var(--sky))' }}
        >
          {user?.imageUrl && user.hasImage ? <img src={user.imageUrl} alt="" className="w-full h-full object-cover" /> : initials}
        </button>
      )}
    >
      {(close) => (
        <div>
          <div className="px-2.5 py-2">
            <div className="text-[13.5px] font-semibold text-ink truncate">{user?.fullName || user?.firstName || 'Your account'}</div>
            <div className="text-[12px] text-faint truncate">{user?.primaryEmailAddress?.emailAddress}</div>
          </div>
          <div className="v-msep" />
          <button className="v-mi" onClick={() => { close(); clerk.openUserProfile(); }}><UserRound />Manage account</button>
          <button className="v-mi" onClick={() => { close(); void clerk.signOut({ redirectUrl: '/' }); }}><LogOut />Sign out</button>
        </div>
      )}
    </Menu>
  );
}
