import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useUser } from '@clerk/clerk-react';
import { ArrowRight, ArrowLeft, AlertCircle, Paperclip, Upload, FileText, X, Menu as MenuIcon, Clock, Plus, FolderOpen, Trash2, Globe2, Calculator, Square } from 'lucide-react';
import { AccountMenu } from '../components/layout/TopBar';
import AppSidebar from '../components/layout/AppSidebar';
import { VIEWS } from '../components/layout/ViewRail';
import { setPendingStart } from '../lib/pendingStart';
import api from '../api';
import { Dialog } from '../components/v4/Menu';
import { toast } from '../components/v4/Toast';
import type { DesignTemplate, DesignTemplateInfo } from '../types/api';
import { useStore } from '../store/useStore';
import { useUi } from '../store/useUi';
import { useWorkspaceMetas, workspaceHref, progressLabel, timeAgo, forgetWorkspaceMeta, FOCUS_START_EVENT, NEW_WORKSPACE_PATH } from '../lib/workspaceMeta';

const TEMPLATE_ICON: Record<DesignTemplate, typeof Globe2> = { market: Globe2, financial: Calculator, blank: Square };

const TONE: Record<string, string> = { ok: 'var(--ok)', work: 'var(--blue)', wait: '#E0A23A', idle: '#C3CBDA' };

/** The server accepts names of 1 to 100 characters. */
const WORKSPACE_NAME_MAX = 100;

export default function BatchSelectionPage() {
  const navigate = useNavigate();
  const { createBatchApi, batches, deleteBatchApi } = useStore();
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

  // Required name, shared by every way of starting
  const [name, setName] = useState('');
  const nameRef = useRef<HTMLInputElement>(null);
  const [nameMissing, setNameMissing] = useState(false);
  // An empty workspace was asked for before there was a name; Enter in the name box then carries on with it
  const [waiting, setWaiting] = useState(false);
  /** The name to create with, or null after asking for it. */
  const requireName = (empty = false): string | null => {
    const typed = name.trim();
    if (typed) return typed;
    setWaiting(empty);
    setNameMissing(true);
    nameRef.current?.focus();
    return null;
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

  useEffect(() => { if (isNew) nameRef.current?.focus(); }, [isNew]);

  // "New workspace" again while already here: bring the question box into view and focus it
  useEffect(() => {
    const onFocus = () => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      nameRef.current?.focus();
      setNudge(n => n + 1);
    };
    window.addEventListener(FOCUS_START_EVENT, onFocus);
    return () => window.removeEventListener(FOCUS_START_EVENT, onFocus);
  }, []);

  // Starting structures from the server; the section stays hidden if they cannot be loaded
  const [templates, setTemplates] = useState<DesignTemplateInfo[]>([]);
  useEffect(() => {
    let live = true;
    api.getDesignTemplates().then(t => { if (live) setTemplates(t); }).catch(() => { /* offered only when available */ });
    return () => { live = false; };
  }, []);
  const [picked, setPicked] = useState<DesignTemplate | null>(null);

  const start = async (q = question, template: DesignTemplate | null = null) => {
    if ((!q.trim() && !startFile && !template) || starting || !createBatchApi) return;
    setPicked(template);
    const typed = requireName();
    if (!typed) return;
    setStarting(true);
    setStartError('');
    try {
      const id = await createBatchApi(typed);
      setPendingStart(id, q.trim(), startFile, template);
      navigate(`/dashboard/table?batch=${id}`);
    } catch {
      setStartError('Could not create the workspace. Please try again.');
      setStarting(false);
      setPicked(null);
    }
  };

  // ── Deleting a workspace from the recent list ──
  const [toDelete, setToDelete] = useState<{ id: string; name: string } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const confirmDelete = async () => {
    if (!toDelete || !deleteBatchApi) return;
    setDeleting(true);
    try {
      const gone = toDelete;
      const ok = await deleteBatchApi(gone.id);
      forgetWorkspaceMeta(gone.id);
      setToDelete(null);
      toast(ok ? `Deleted “${gone.name}”` : `The server could not delete “${gone.name}”. It may come back when you reload.`, { tone: ok ? 'ok' : 'err' });
    } finally { setDeleting(false); }
  };

  // No question yet: open an empty workspace and describe it in the conversation
  const startEmpty = async () => {
    if (starting || !createBatchApi) return;
    const typed = requireName(true);
    if (!typed) return;
    setStarting(true);
    setStartError('');
    try {
      const id = await createBatchApi(typed);
      navigate(`/dashboard/table?batch=${id}`);
    } catch {
      setStartError('Could not create the workspace. Please try again.');
      setStarting(false);
    }
  };

  const onNameEnter = () => {
    if (!name.trim()) { setNameMissing(true); return; }
    if (waiting) void startEmpty();
    else if (question.trim() || startFile) void start();
    else askRef.current?.focus();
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
            <div className={`pb-2.5 mb-3 border-b ${nameMissing ? 'border-err' : 'border-line'}`}>
              <div className="flex items-center gap-2">
                <label htmlFor="ws-name" className="text-[14px] font-bold text-ink shrink-0">Workspace name <span className="text-err" aria-hidden="true">*</span></label>
                <input
                  ref={nameRef}
                  id="ws-name"
                  value={name}
                  onChange={e => { setName(e.target.value); if (e.target.value.trim()) setNameMissing(false); }}
                  onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); onNameEnter(); } }}
                  maxLength={WORKSPACE_NAME_MAX}
                  disabled={starting}
                  required
                  autoFocus
                  aria-invalid={nameMissing}
                  aria-describedby={nameMissing ? 'ws-name-error' : undefined}
                  autoComplete="off"
                  placeholder="e.g. 2027 pricing plan"
                  data-testid="start-name"
                  className="flex-1 min-w-0 border-0 bg-transparent text-[14px] font-bold text-ink placeholder:font-normal placeholder:text-faint outline-none"
                />
              </div>
              {nameMissing && <p id="ws-name-error" role="alert" className="v-fade-in mt-1 text-[12.5px] text-err" data-testid="name-error">Enter a workspace name to continue</p>}
            </div>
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
              onChange={e => { setQuestion(e.target.value); setWaiting(false); }}
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void start(); } }}
              rows={2}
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

          {templates.length > 0 && (
            <section className="v-stg w-full max-w-[680px] mt-8" style={{ animationDelay: '210ms' }} aria-labelledby="tpl-h" data-testid="templates">
              <h2 id="tpl-h" className="v-label mb-2.5">Or start from a model</h2>
              <div className="v-tpls">
                {templates.map(t => {
                  const Icon = TEMPLATE_ICON[t.id] ?? Square;
                  return (
                    <button key={t.id} className="v-tile v-tpl" onClick={() => void start(question, t.id)} disabled={starting} aria-busy={starting && picked === t.id} data-testid={`template-${t.id}`}>
                      <span className="ic">{starting && picked === t.id ? <span className="v-spin" /> : <Icon />}</span>
                      <b>{t.title}</b>
                      <span>{t.description}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          <div className="v-stg mt-3 text-[13px] text-ink-muted" style={{ animationDelay: '220ms' }}>
            or <button className="font-semibold text-btn hover:underline disabled:opacity-60" onClick={() => void startEmpty()} disabled={starting} data-testid="new-empty">start an empty workspace</button> and describe it in the conversation
          </div>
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
                    <section className="v-stg relative" style={{ animationDelay: '120ms' }} aria-labelledby="continue-h" data-testid="continue">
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
                      <button className="v-card-del" onClick={() => setToDelete({ id: b.id, name: b.name })} aria-label={`Delete ${b.name}`} title="Delete workspace" data-testid="continue-delete"><Trash2 /></button>
                    </section>
                  );
                })()}

                {/* 2. New */}
                <div className="v-stg mt-3" style={{ animationDelay: '170ms' }}>
                  <button className="v-tile v-new-tile w-full !flex-row items-center !gap-3" onClick={() => navigate(NEW_WORKSPACE_PATH)} data-testid="home-new">
                    <span className="w-8 h-8 rounded-md bg-tint text-btn grid place-items-center shrink-0"><Plus className="h-4 w-4" /></span>
                    <span className="flex flex-col">
                      <b className="text-[14px] text-ink">New workspace</b>
                      <span className="text-[12.5px] text-ink-muted">Ask a question or start from a file</span>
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
                          <li key={b.id} className="has-del">
                            <button className="del" onClick={() => setToDelete({ id: b.id, name: b.name })} aria-label={`Delete ${b.name}`} title="Delete workspace" data-testid="recent-delete"><Trash2 /></button>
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

      <Dialog open={!!toDelete} onClose={() => setToDelete(null)}>
        <h3>Delete “{toDelete?.name}”?</h3>
        <p>The workspace, its table, scenarios and conversation are removed for good.</p>
        <div className="da">
          <button className="v-btn sec" onClick={() => setToDelete(null)}>Cancel</button>
          <button className="v-btn danger" onClick={() => void confirmDelete()} disabled={deleting} data-testid="recent-delete-confirm">{deleting ? <span className="v-spin" /> : 'Delete workspace'}</button>
        </div>
      </Dialog>
    </div>
  );
}

function greeting(): string {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}
