import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useUser } from '@clerk/clerk-react';
import { ArrowRight, ArrowLeft, AlertCircle, Sparkles, TrendingUp, DollarSign, Activity, Paperclip, Upload, FileText, X, Menu as MenuIcon, Clock, Plus, FolderOpen } from 'lucide-react';
import { AccountMenu } from '../components/layout/TopBar';
import AppSidebar from '../components/layout/AppSidebar';
import { VIEWS } from '../components/layout/ViewRail';
import { setPendingStart } from '../lib/pendingStart';
import { useStore } from '../store/useStore';
import { useUi } from '../store/useUi';
import { useWorkspaceMetas, workspaceHref, progressLabel, timeAgo, FOCUS_START_EVENT, NEW_WORKSPACE_PATH } from '../lib/workspaceMeta';

const TONE: Record<string, string> = { ok: 'var(--ok)', work: 'var(--blue)', wait: '#E0A23A', idle: '#C3CBDA' };

// Starting points: each one asks the advisor for a table, so it works like any other workspace
const STARTER_WORKSPACES = [
  {
    id: 'starter-healthcare', name: 'Healthcare spending outlook', icon: Activity, badge: 'Healthcare',
    desc: 'National spending on hospital care, physician services, prescription drugs and other care',
    question: 'Build a yearly table of US national health spending in $B, 2020 to 2024: hospital care, physician and clinical services, prescription drugs, and other care, with a calculated total. Fill it with your best estimates.',
  },
  {
    id: 'starter-growth', name: 'SaaS revenue growth', icon: TrendingUp, badge: 'Growth',
    desc: 'Recurring revenue by customer tier, ready for a 12% growth goal',
    question: 'Build a yearly table of recurring revenue in $M for a SaaS company, 2020 to 2024: enterprise, mid-market and small business tiers, with a calculated total. Fill it with typical estimates. I want to plan 12% growth.',
  },
  {
    id: 'starter-cost', name: 'Operating cost plan', icon: DollarSign, badge: 'Costs',
    desc: 'R&D, sales and marketing, and general costs, to see where savings would come from',
    question: 'Build a yearly table of operating costs in $M for a software company, 2020 to 2024: research and development, sales and marketing, and general and administrative, with a calculated total. Fill it with typical estimates. I want to see where savings could come from.',
  },
  {
    id: 'starter-pricing', name: 'Pricing and volume', icon: Sparkles, badge: 'Pricing',
    desc: 'Revenue by plan, with price and customers as context',
    question: 'Build a yearly table for pricing decisions, 2020 to 2024: revenue in $M for the basic, standard and premium plans with a calculated total, and average price per month in $ as a context row that is not optimised. Fill it with typical estimates.',
  },
];

export default function BatchSelectionPage() {
  const navigate = useNavigate();
  const { hash } = useLocation();
  const { createBatchApi, batches } = useStore();
  const batchesLoaded = useStore(s => s.batchesLoaded);
  const setNavDrawer = useUi(s => s.setNavDrawer);
  const metas = useWorkspaceMetas();
  const { user } = useUser();
  const [params] = useSearchParams();

  // Every workspace, most recently used first: the first one is offered as "Continue"
  const recent = useMemo(
    () => batches
      .map(b => ({ ...b, at: metas[b.id]?.lastOpened || (b.createdAt ? Date.parse(b.createdAt) : 0) || 0 }))
      .sort((a, b) => b.at - a.at),
    [batches, metas],
  );

  // Create-empty state
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newBatchName, setNewBatchName] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');

  // Template being opened
  const [selecting, setSelecting] = useState<string | null>(null);

  const handleSelectStarter = async (starter: typeof STARTER_WORKSPACES[0]) => {
    if (selecting || !createBatchApi) return;
    setSelecting(starter.id);
    setStartError('');
    try {
      const id = await createBatchApi(starter.name);
      setPendingStart(id, starter.question);
      navigate(`/dashboard/table?batch=${id}`);
    } catch {
      setStartError('Could not create the workspace. Please try again.');
      setSelecting(null);
    }
  };

  const handleCreateBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newBatchName.trim();
    if (!name) return;
    setCreating(true);
    setCreateError('');
    try {
      const createdId = await createBatchApi!(name);
      navigate(`/dashboard/table?batch=${createdId}`);
    } catch {
      setCreateError('Could not create the workspace. Please try again.');
      setCreating(false);
    }
  };

  // ── Start: a question (and optional file) creates a workspace and hands both to the conversation ──
  // A question carried over from the landing page pre-fills the box
  const [question, setQuestion] = useState(() => {
    try {
      const q = sessionStorage.getItem('inferalytics-ask') || '';
      if (q) sessionStorage.removeItem('inferalytics-ask');
      return q;
    } catch { return ''; }
  });
  const [startFile, setStartFile] = useState<File | null>(null);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const askRef = useRef<HTMLTextAreaElement>(null);
  const [nudge, setNudge] = useState(0);

  // Home offers what you were doing first; the question box lives on its own screen (?new=1).
  // A question carried over from the landing page goes straight there.
  const [carried] = useState(() => !!question);
  const isNew = params.has('new') || carried;

  useEffect(() => { if (isNew) askRef.current?.focus(); }, [isNew]);

  // "New workspace" again while already here: bring the question box into view and focus it
  useEffect(() => {
    const onFocus = () => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      askRef.current?.focus();
      setNudge(n => n + 1);
    };
    window.addEventListener(FOCUS_START_EVENT, onFocus);
    return () => window.removeEventListener(FOCUS_START_EVENT, onFocus);
  }, []);

  // Sidebar "Templates" link
  useEffect(() => {
    if (hash === '#templates') document.getElementById('templates')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [hash]);

  const nameFrom = (q: string, f: File | null) => {
    const base = q.trim().replace(/\s+/g, ' ');
    if (base) {
      const short = base.length > 48 ? `${base.slice(0, 46).replace(/\s+\S*$/, '')}…` : base;
      return short.charAt(0).toUpperCase() + short.slice(1).replace(/[?.!]+$/, '');
    }
    return f ? f.name.replace(/\.[^.]+$/, '') : `Workspace ${new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
  };

  const start = async (q = question) => {
    if ((!q.trim() && !startFile) || starting || !createBatchApi) return;
    setStarting(true);
    setStartError('');
    try {
      const id = await createBatchApi(nameFrom(q, startFile));
      setPendingStart(id, q.trim(), startFile);
      navigate(`/dashboard/table?batch=${id}`);
    } catch {
      setStartError('Could not create the workspace. Please try again.');
      setStarting(false);
    }
  };

  const PROMPTS = [
    'Plan our operating expenses for the next three years',
    'Help me hit a growth target next year',
    'Help me reduce operating costs',
    'I want to test raising prices',
  ];
  const PROMPT_LABEL = ['Plan operating expenses', 'Hit a growth target', 'Reduce operating costs', 'Test a price change'];

  return (
    <div className="flex h-screen w-full overflow-hidden bg-page">
      <AppSidebar />

      <div className="flex-1 min-w-0 h-full overflow-y-auto flex flex-col" data-testid="start-page">
        {/* Small screens: the sidebar opens as a drawer */}
        <header className="lg:hidden h-[52px] shrink-0 bg-white border-b border-line flex items-center justify-between px-3 sticky top-0 z-20">
          <div className="flex items-center gap-2">
            <button className="v-ib sm" onClick={() => setNavDrawer(true)} aria-label="Workspaces" data-testid="nav-drawer-open"><MenuIcon /></button>
            <img src="/brand/inferalytics-logo-full.svg" alt="Inferalytics" className="h-6 w-auto" />
          </div>
          <AccountMenu />
        </header>

        {isNew ? (
        <main key="new" className="v-fade-in flex-1 w-full flex flex-col items-center px-4 pt-[9vh] pb-16" data-testid="new-screen">
          {recent.length > 0 && (
            <button className="v-btn ghost sm self-start -mt-[5vh] mb-[3vh] lg:ml-4" onClick={() => navigate('/batch-select')} data-testid="back-home">
              <ArrowLeft />Back to your workspaces
            </button>
          )}
          <h1 className="v-stg text-[30px] font-bold tracking-[-0.02em] text-ink text-center">What do you want to create?</h1>
          <p className="v-stg text-[15px] text-ink-muted mt-1.5 mb-6 text-center" style={{ animationDelay: '60ms' }}>
            Describe a decision or a plan. I'll sketch the table while we talk.
          </p>

          <div
            key={nudge}
            className={`v-stg w-full max-w-[680px] bg-white border border-line rounded-[10px] shadow-[var(--sh2)] pt-3.5 pb-2.5 pl-[18px] pr-3.5 focus-within:border-[#B9CCEA] focus-within:shadow-[var(--sh3)] transition-shadow ${nudge ? 'v-nudge' : ''}`}
            style={{ animationDelay: nudge ? undefined : '120ms' }}
            onDragOver={e => e.preventDefault()}
            onDrop={e => { e.preventDefault(); const f = e.dataTransfer.files?.[0]; if (f) setStartFile(f); }}
          >
            {startFile && (
              <div className="v-fade-in mb-2 inline-flex items-center gap-2 h-7 pl-2.5 pr-1 rounded-md border border-[#A9DCC3] bg-[#F6FCF9] text-[12.5px] text-[var(--file)]">
                <FileText className="h-3.5 w-3.5" />
                <span className="max-w-[260px] truncate">{startFile.name}</span>
                <button className="v-ib sm !w-5 !h-5" aria-label="Remove file" onClick={() => setStartFile(null)}><X /></button>
              </div>
            )}
            <textarea
              ref={askRef}
              value={question}
              onChange={e => setQuestion(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void start(); } }}
              rows={2}
              autoFocus
              placeholder="e.g. Plan our operating expenses for the next three years"
              aria-label="Describe what you want to create"
              data-testid="start-input"
              className="w-full border-0 resize-none bg-transparent text-[16px] leading-[1.5] min-h-[56px] text-ink placeholder:text-faint outline-none"
            />
            <div className="flex items-center gap-2">
              <input ref={fileRef} type="file" className="hidden" accept=".csv,.xlsx,.xls,.json" onChange={e => { const f = e.target.files?.[0]; if (f) setStartFile(f); e.target.value = ''; }} />
              <button className="v-ib" onClick={() => fileRef.current?.click()} aria-label="Attach a file" title="Attach CSV, Excel or JSON"><Paperclip /></button>
              <span className="flex-1 text-[12px] text-faint hidden sm:block">Enter to start · Shift+Enter for a new line · drop a file here</span>
              <button className="v-btn primary" onClick={() => void start()} disabled={(!question.trim() && !startFile) || starting} data-testid="start-go">
                {starting ? <><span className="v-spin" />Creating your workspace…</> : <>Start<ArrowRight /></>}
              </button>
            </div>
          </div>
          {startError && <div role="alert" className="v-shake mt-3 text-[13px] text-err flex items-center gap-1.5"><AlertCircle className="h-4 w-4" />{startError}</div>}

          <div className="v-stg flex gap-2 flex-wrap justify-center mt-4 max-w-[720px]" style={{ animationDelay: '200ms' }}>
            {PROMPTS.map((p, i) => (
              <button key={p} className="v-chip" onClick={() => { setQuestion(p); void start(p); }} disabled={starting}>{PROMPT_LABEL[i]}</button>
            ))}
            <button className="v-chip file" onClick={() => fileRef.current?.click()}><Upload />Start from a file</button>
          </div>

          <div className="v-stg mt-3 text-[13px] text-ink-muted" style={{ animationDelay: '220ms' }}>
            {showCreateForm ? (
              <form onSubmit={handleCreateBatch} className="v-fade-in flex gap-1.5 items-center">
                <input className="v-input h-8 w-[240px]" autoFocus placeholder="Name the workspace" value={newBatchName} onChange={e => setNewBatchName(e.target.value)} disabled={creating} data-testid="empty-name" />
                <button className="v-btn primary sm" disabled={creating || !newBatchName.trim()}>{creating ? <><span className="v-spin" />Creating…</> : 'Create'}</button>
                <button type="button" className="v-btn ghost sm" onClick={() => setShowCreateForm(false)}>Cancel</button>
              </form>
            ) : (
              <>or <button className="font-semibold text-btn hover:underline" onClick={() => setShowCreateForm(true)} data-testid="new-empty">start an empty workspace</button> and describe it in the conversation</>
            )}
          </div>
          {createError && <div role="alert" className="v-shake mt-2 text-[12.5px] text-err">{createError}</div>}

          <section id="templates" className="v-stg w-full max-w-[880px] mt-10 scroll-mt-6" style={{ animationDelay: '300ms' }} aria-labelledby="tpl-h">
            <div className="flex items-baseline justify-between mb-2.5">
              <h2 id="tpl-h" className="v-label">Start from a template</h2>
              <span className="text-[12px] text-faint">Starts with estimates you can replace</span>
            </div>
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {STARTER_WORKSPACES.map(st => {
                const Icon = st.icon;
                const isSel = selecting === st.id;
                return (
                  <button key={st.id} className="v-tile" onClick={() => void handleSelectStarter(st)} disabled={!!selecting} data-testid={`tpl-${st.id}`}>
                    <span className="flex items-center gap-2">
                      <span className="w-7 h-7 rounded-md bg-tint text-btn grid place-items-center shrink-0"><Icon className="h-4 w-4" /></span>
                      <span className="v-tag blue">{st.badge}</span>
                      {isSel && <span className="v-spin ml-auto" />}
                    </span>
                    <b className="text-[14px] text-ink mt-1.5 leading-snug">{st.name}</b>
                    <span className="text-[12.5px] text-ink-muted leading-snug">{st.desc}</span>
                  </button>
                );
              })}
            </div>
          </section>
        </main>
        ) : (
        <main key="home" className="v-fade-in flex-1 w-full flex flex-col items-center px-4 pt-[9vh] pb-16" data-testid="home-screen">
          <div className="w-full max-w-[880px]">
            <h1 className="v-stg text-[30px] font-bold tracking-[-0.02em] text-ink">{greeting()}{user?.firstName ? `, ${user.firstName}` : ''}</h1>
            <p className="v-stg text-[15px] text-ink-muted mt-1.5 mb-7" style={{ animationDelay: '60ms' }}>
              {recent.length ? 'Pick up where you left off, or start something new.' : 'Start your first workspace: describe a decision or a plan and I\'ll build the table with you.'}
            </p>

            {!batchesLoaded && recent.length === 0 ? (
              <div className="v-stg grid gap-2.5" data-testid="home-loading">
                <div className="v-skel h-[132px] rounded-[10px]" />
                <div className="v-skel h-[52px] rounded-[10px]" />
                <div className="v-skel h-[52px] rounded-[10px]" />
              </div>
            ) : recent.length === 0 ? (
              <section className="v-stg v-tile items-center text-center py-12" style={{ animationDelay: '120ms' }} data-testid="home-empty">
                <span className="w-11 h-11 rounded-xl bg-tint text-btn grid place-items-center mb-2"><FolderOpen className="h-5 w-5" /></span>
                <b className="text-[16px] text-ink">No workspaces yet</b>
                <span className="text-[13.5px] text-ink-muted max-w-[420px]">A workspace holds one table, the conversation that built it, and the scenarios you compare.</span>
                <button className="v-btn primary mt-4" onClick={() => navigate(NEW_WORKSPACE_PATH)} data-testid="home-new"><Plus />New workspace</button>
              </section>
            ) : (
              <>
                {/* 1. Continue: the workspace used last */}
                {(() => {
                  const b = recent[0];
                  const m = metas[b.id] ?? {};
                  const p = progressLabel(m);
                  const view = VIEWS.find(v => v.id === m.view)?.label;
                  return (
                    <section className="v-stg" style={{ animationDelay: '120ms' }} aria-labelledby="continue-h" data-testid="continue">
                      <h2 id="continue-h" className="v-label mb-2.5">Continue</h2>
                      <button className="v-tile v-resume w-full !p-5 !gap-2" onClick={() => navigate(workspaceHref(b.id))} data-testid="continue-go">
                        <span className="flex items-start justify-between gap-4 w-full">
                          <b className="text-[18px] text-ink leading-snug line-clamp-2">{b.name}</b>
                          <span className="v-btn primary sm shrink-0 go">Continue<ArrowRight /></span>
                        </span>
                        <span className="flex items-center gap-1.5 text-[13.5px] text-ink-muted">
                          <i className="w-2 h-2 rounded-full shrink-0" style={{ background: TONE[p.tone] }} />{p.text}
                        </span>
                        <span className="flex items-center gap-3 text-[12.5px] text-faint">
                          {m.lastOpened ? <span className="flex items-center gap-1"><Clock className="h-3.5 w-3.5" />Opened {timeAgo(m.lastOpened)}</span> : null}
                          {view ? <span>Opens on {view}</span> : null}
                        </span>
                      </button>
                    </section>
                  );
                })()}

                {/* 2. New */}
                <div className="v-stg mt-3" style={{ animationDelay: '170ms' }}>
                  <button className="v-tile v-new-tile w-full !flex-row items-center !gap-3" onClick={() => navigate(NEW_WORKSPACE_PATH)} data-testid="home-new">
                    <span className="w-8 h-8 rounded-md bg-tint text-btn grid place-items-center shrink-0"><Plus className="h-4 w-4" /></span>
                    <span className="flex flex-col">
                      <b className="text-[14px] text-ink">New workspace</b>
                      <span className="text-[12.5px] text-ink-muted">Ask a question, start from a file or pick a template</span>
                    </span>
                    <ArrowRight className="h-4 w-4 ml-auto text-faint" />
                  </button>
                </div>

                {/* 3. Recent activity */}
                {recent.length > 1 && (
                  <section className="v-stg mt-10" style={{ animationDelay: '220ms' }} aria-labelledby="recent-h" data-testid="recent">
                    <div className="flex items-baseline justify-between mb-2.5">
                      <h2 id="recent-h" className="v-label">Recent activity</h2>
                      {recent.length > 7 && <span className="text-[12px] text-faint">Showing 6 of {recent.length - 1} · all are in the sidebar</span>}
                    </div>
                    <ul className="v-recent">
                      {recent.slice(1, 7).map(b => {
                        const m = metas[b.id] ?? {};
                        const p = progressLabel(m);
                        return (
                          <li key={b.id}>
                            <button onClick={() => navigate(workspaceHref(b.id))} data-testid="recent-item">
                              <b className="nm">{b.name}</b>
                              <span className="st"><i style={{ background: TONE[p.tone] }} />{p.text}</span>
                              <span className="when">{m.lastOpened ? timeAgo(m.lastOpened) : b.at ? `Created ${timeAgo(b.at)}` : ''}</span>
                              <ArrowRight className="go" />
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                )}
              </>
            )}
          </div>
        </main>
        )}
      </div>
    </div>
  );
}

function greeting(): string {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}
