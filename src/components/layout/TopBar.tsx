import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useClerk, useUser } from '@clerk/clerk-react';
import {
  ChevronDown, Plus, Trash2, MoreHorizontal, SlidersHorizontal, Database,
  LogOut, UserRound, RotateCcw, MessageSquare, ArrowLeftRight, Menu as Menu2,
} from 'lucide-react';
import { useStore } from '../../store/useStore';
import ModelMenu from './ModelMenu';
import { Menu, Dialog } from '../v4/Menu';
import { toast } from '../v4/Toast';
import { useUi } from '../../store/useUi';
import { forgetWorkspaceMeta, FOCUS_START_EVENT, NEW_WORKSPACE_PATH } from '../../lib/workspaceMeta';
import { viewPath } from '../../lib/links';


export const RESET_CONVERSATION_EVENT = 'inferalytics:reset-conversation';

export default function TopBar() {
  const navigate = useNavigate();
  const { batches, activeBatchId, deleteBatchApi, leftSidebarOpen, setLeftSidebarOpen } = useStore();
  const { setNavDrawer, setNavExpanded } = useUi();
  const active = batches.find(b => b.id === activeBatchId);

  const [busy, setBusy] = useState(false);
  const [toDelete, setToDelete] = useState<{ id: string; name: string } | null>(null);

  // Switching and creating live in the sidebar; on small screens it opens as a drawer
  const showWorkspaces = () => {
    if (window.innerWidth < 1024) setNavDrawer(true);
    else {
      // the sidebar opens over the conversation when the two would crowd the page, otherwise in place
      const crowded = useStore.getState().leftSidebarOpen && !window.matchMedia('(min-width: 1600px)').matches;
      if (crowded) useUi.getState().setNavPeek(true); else setNavExpanded(true);
      requestAnimationFrame(() => (document.querySelector('[data-testid=nav-search]') as HTMLInputElement | null)?.focus());
    }
  };

  const confirmDelete = async () => {
    if (!toDelete || !deleteBatchApi) return;
    setBusy(true);
    try {
      const ok = await deleteBatchApi(toDelete.id);
      forgetWorkspaceMeta(toDelete.id);
      setToDelete(null);
      toast(ok ? `Deleted “${toDelete.name}”` : `The server could not delete “${toDelete.name}”. It may come back when you reload.`, { tone: ok ? 'ok' : 'err' });
      navigate('/batch-select');
    } finally { setBusy(false); }
  };

  return (
    <header className="h-[52px] shrink-0 bg-white border-b border-line flex items-center justify-between px-3 gap-3 relative z-50">
      <div className="flex items-center gap-1 min-w-0">
        <button className="v-ib sm lg:hidden" onClick={() => setNavDrawer(true)} aria-label="Workspaces" title="Workspaces" data-testid="nav-drawer-open">
          <Menu2 />
        </button>
        <button
          className={`v-ib sm lg:hidden ${leftSidebarOpen ? 'on' : ''}`}
          onClick={() => setLeftSidebarOpen(!leftSidebarOpen)}
          aria-label="Toggle conversation"
        >
          <MessageSquare />
        </button>

        <Menu
          width={280}
          trigger={({ toggle, open }) => (
            <button
              onClick={toggle}
              aria-haspopup="menu"
              aria-expanded={open}
              data-testid="ws-menu"
              className="flex items-center gap-1.5 h-8 px-2.5 rounded-md font-semibold text-[14px] text-ink hover:bg-line2 max-w-[min(340px,calc(100vw-180px))] md:max-w-[420px] transition-colors"
            >
              <span className="truncate">{active?.name ?? <span className="inline-block w-28 h-3 rounded bg-line2 align-middle" />}</span>
              <ChevronDown className="h-4 w-4 text-faint shrink-0" />
            </button>
          )}
        >
          {(close) => (
            <div>
              <div className="px-2.5 pt-2 pb-1.5">
                <div className="text-[13.5px] font-semibold text-ink truncate">{active?.name ?? 'This workspace'}</div>
                {active?.createdAt && <div className="text-[12px] text-faint">Created {new Date(active.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</div>}
              </div>
              <div className="v-msep" />
              <button className="v-mi" onClick={() => { close(); showWorkspaces(); }} data-testid="ws-switch"><ArrowLeftRight />Switch workspace</button>
              <button className="v-mi" onClick={() => { close(); navigate(NEW_WORKSPACE_PATH); requestAnimationFrame(() => window.dispatchEvent(new CustomEvent(FOCUS_START_EVENT))); }} data-testid="ws-new"><Plus />New workspace</button>
              <div className="v-msep" />
              <button
                className="v-mi danger"
                disabled={!active}
                onClick={() => { close(); if (active) setToDelete({ id: active.id, name: active.name }); }}
                data-testid="ws-delete"
              >
                <Trash2 />Delete this workspace
              </button>
            </div>
          )}
        </Menu>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <ModelMenu />
        <Menu
          align="right"
          width={300}
          trigger={({ toggle, open }) => (
            <button className={`v-ib ${open ? 'on' : ''}`} onClick={toggle} aria-label="More" title="More" data-testid="more-menu">
              <MoreHorizontal />
            </button>
          )}
        >
          {(close) => (
            <div>
              <button className="v-mi" onClick={() => { close(); navigate(viewPath('setup', activeBatchId)); }}>
                <SlidersHorizontal /><span>Model setup<span className="ms">Target metric, horizon, segments</span></span>
              </button>
              <button className="v-mi" onClick={() => { close(); navigate(viewPath('records', activeBatchId)); }}>
                <Database /><span>Uploaded records<span className="ms">Rows received from your files</span></span>
              </button>
              <div className="v-msep" />
              <button className="v-mi danger" onClick={() => { close(); window.dispatchEvent(new CustomEvent(RESET_CONVERSATION_EVENT)); }}>
                <RotateCcw />Clear conversation
              </button>
            </div>
          )}
        </Menu>

        <div className="lg:hidden"><AccountMenu /></div>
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

/** Account actions (Clerk): an avatar in the top bar, or a name row at the foot of the sidebar. */
export function AccountMenu({ variant = 'avatar', placement = 'down' }: { variant?: 'avatar' | 'row'; placement?: 'down' | 'up' } = {}) {
  const { user } = useUser();
  const clerk = useClerk();
  const initials = ((user?.firstName?.[0] ?? '') + (user?.lastName?.[0] ?? '')).toUpperCase()
    || (user?.primaryEmailAddress?.emailAddress?.[0] ?? 'U').toUpperCase();
  return (
    <Menu
      align={variant === 'row' ? 'left' : 'right'}
      placement={placement}
      width={250}
      trigger={({ toggle }) => variant === 'row' ? (
        <button onClick={toggle} aria-label="Account" data-testid="account-menu" className="v-nav-acct">
          <span className="av" style={{ background: 'linear-gradient(135deg, var(--navy), var(--sky))' }}>
            {user?.imageUrl && user.hasImage ? <img src={user.imageUrl} alt="" /> : initials}
          </span>
          <span className="min-w-0 text-left">
            <span className="block text-[13px] font-semibold text-ink truncate">{user?.fullName || user?.firstName || 'Your account'}</span>
            <span className="block text-[11.5px] text-faint truncate">{user?.primaryEmailAddress?.emailAddress}</span>
          </span>
        </button>
      ) : (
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
          <button className="v-mi" onClick={() => { close(); toast('Signing out…', { tone: 'info' }); void clerk.signOut({ redirectUrl: '/' }); }}><LogOut />Sign out</button>
        </div>
      )}
    </Menu>
  );
}
