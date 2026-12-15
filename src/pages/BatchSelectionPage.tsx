import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, AlertCircle, Sparkles, TrendingUp, DollarSign, Activity, Search, Paperclip, Upload, FileText, X, Trash2 } from 'lucide-react';
import { AccountMenu } from '../components/layout/TopBar';
import { Dialog } from '../components/v4/Menu';
import { toast } from '../components/v4/Toast';
import { afterExit } from '../lib/motion';
import { setPendingStart } from '../lib/pendingStart';
import api from '../api';
import type { SessionBatch } from '../types/api';
import { useStore } from '../store/useStore';

function formatDate(iso?: string) {
  if (!iso) return 'Today';
  try {
    return new Date(iso).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return 'Recent';
  }
}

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
  const { createBatchApi, switchBatchApi, deleteBatchApi, batches: storeBatches} = useStore();

  const [loading, setLoading] = useState(true);
  const [batches, setBatches] = useState<SessionBatch[]>([]);
  const [activeBatchId, setActiveBatchId] = useState<string | null>(null);
  const [filter, setFilter] = useState('');

  // Create-new-batch state
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newBatchName, setNewBatchName] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');

  // Selecting state
  const [selecting, setSelecting] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const session = await api.getBatchSession();
        const sessionBatches = session.batches ?? [];
        
        // Merge with store batches if any exist
        const mergedMap = new Map<string, SessionBatch>();
        sessionBatches.forEach(b => mergedMap.set(b.batch_id, b));
        
        storeBatches.forEach(b => {
          if (!mergedMap.has(b.id)) {
            mergedMap.set(b.id, {
              batch_id: b.id,
              batch_name: b.name,
              created_at: new Date().toISOString(),
              is_active: b.status === 'active',
            });
          }
        });

        const finalBatches = Array.from(mergedMap.values());
        setBatches(finalBatches);
        setActiveBatchId(session.active_batch?.batch_id ?? storeBatches[0]?.id ?? null);
      } catch (e) {
        console.warn('getBatchSession note, using store batches:', e);
        if (storeBatches.length > 0) {
          setBatches(storeBatches.map(b => ({
            batch_id: b.id,
            batch_name: b.name,
            created_at: new Date().toISOString(),
            is_active: b.status === 'active',
          })));
        }
      } finally {
        setLoading(false);
      }
    })();
  }, [storeBatches]);

  const handleSelectBatch = async (batchId: string) => {
    setSelecting(batchId);
    try {
      if (switchBatchApi) {
        await switchBatchApi(batchId);
      }
      navigate(`/dashboard/conversation?batch=${batchId}`);
    } catch {
      navigate(`/dashboard/conversation?batch=${batchId}`);
    }
  };

  const handleSelectStarter = async (starter: typeof STARTER_WORKSPACES[0]) => {
    if (selecting || !createBatchApi) return;
    setSelecting(starter.id);
    setStartError('');
    try {
      const id = await createBatchApi(starter.name);
      setPendingStart(id, starter.question);
      navigate(`/dashboard/conversation?batch=${id}`);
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
      navigate(`/dashboard/conversation?batch=${createdId}`);
    } catch {
      setCreateError('Failed to create workspace. Please try again.');
      setCreating(false);
    }
  };

  const filteredBatches = batches.filter((b) =>
    b.batch_name.toLowerCase().includes(filter.toLowerCase())
  );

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
  const [toDelete, setToDelete] = useState<SessionBatch | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const askRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => { if (question) askRef.current?.focus(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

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
      navigate(`/dashboard/conversation?batch=${id}`);
    } catch {
      setStartError('Could not create the workspace. Please try again.');
      setStarting(false);
    }
  };

  const confirmDelete = async () => {
    if (!toDelete || !deleteBatchApi) return;
    setDeleting(true);
    try {
      const gone = toDelete;
      const ok = await deleteBatchApi(gone.batch_id);
      setToDelete(null);
      toast(ok ? `Deleted “${gone.batch_name}”` : `The server could not delete “${gone.batch_name}”. It may come back when you reload.`, { tone: ok ? 'ok' : 'err' });
      setRemoving(gone.batch_id);
      await afterExit(200);
      setBatches(prev => prev.filter(b => b.batch_id !== gone.batch_id));
      setRemoving(null);
    } finally { setDeleting(false); }
  };

  const PROMPTS = [
    'Plan our operating expenses for the next three years',
    'Help me hit a growth target next year',
    'Help me reduce operating costs',
    'I want to test raising prices',
  ];
  const PROMPT_LABEL = ['Plan operating expenses', 'Hit a growth target', 'Reduce operating costs', 'Test a price change'];

  const sorted = [...filteredBatches].sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''));

  return (
    <div className="min-h-screen w-full bg-page flex flex-col">
      <header className="h-[52px] shrink-0 bg-white border-b border-line flex items-center justify-between px-4">
        <img src="/brand/inferalytics-logo-full.svg" alt="Inferalytics" className="h-6 w-auto" />
        <AccountMenu />
      </header>

      <main className="flex-1 w-full flex flex-col items-center px-4 pt-[9vh] pb-16">
        <h1 className="v-stg text-[30px] font-bold tracking-[-0.02em] text-ink text-center">What do you want to create?</h1>
        <p className="v-stg text-[15px] text-ink-muted mt-1.5 mb-6 text-center" style={{ animationDelay: '60ms' }}>
          Describe a decision or a plan. I'll sketch the table while we talk.
        </p>

        <div
          className="v-stg w-full max-w-[680px] bg-white border border-line rounded-[10px] shadow-[var(--sh2)] pt-3.5 pb-2.5 pl-[18px] pr-3.5 focus-within:border-[#B9CCEA] focus-within:shadow-[var(--sh3)] transition-shadow"
          style={{ animationDelay: '120ms' }}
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

        <div className="v-stg w-full max-w-[880px] grid md:grid-cols-[1fr_300px] gap-6 mt-12" style={{ animationDelay: '280ms' }}>
          <section aria-labelledby="tpl-h">
            <div className="flex items-baseline justify-between mb-2.5">
              <h2 id="tpl-h" className="v-label">Start from a template</h2>
              <span className="text-[12px] text-faint">Starts with estimates you can replace</span>
            </div>
            <div className="grid sm:grid-cols-2 gap-2.5">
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

          <section aria-labelledby="recent-h" className="min-w-0">
            <div className="flex items-baseline justify-between mb-2.5">
              <h2 id="recent-h" className="v-label">Recent workspaces</h2>
              <button className="text-[12.5px] font-semibold text-btn hover:underline" onClick={() => setShowCreateForm(!showCreateForm)} data-testid="new-empty">
                {showCreateForm ? 'Cancel' : 'New empty'}
              </button>
            </div>

            {showCreateForm && (
              <form onSubmit={handleCreateBatch} className="v-fade-in flex gap-1.5 mb-2.5">
                <input className="v-input" autoFocus placeholder="Workspace name" value={newBatchName} onChange={e => setNewBatchName(e.target.value)} disabled={creating} />
                <button className="v-btn primary sm !h-[34px]" disabled={creating || !newBatchName.trim()}>{creating ? <span className="v-spin" /> : 'Create'}</button>
              </form>
            )}
            {createError && <div role="alert" className="v-shake mb-2 text-[12.5px] text-err">{createError}</div>}

            {batches.length > 4 && (
              <div className="relative mb-2">
                <Search className="absolute left-2.5 top-[9px] h-4 w-4 text-faint" />
                <input className="v-input pl-8" placeholder="Search workspaces" value={filter} onChange={e => setFilter(e.target.value)} />
              </div>
            )}

            <div className="v-card divide-y divide-line2 overflow-hidden">
              {loading && <div className="px-3.5 py-3 text-[13px] text-faint flex items-center gap-2"><span className="v-spin" />Loading…</div>}
              {!loading && sorted.length === 0 && (
                <div className="px-3.5 py-4 text-[13px] text-faint">{filter ? 'No workspaces match.' : 'Nothing yet — your workspaces will appear here.'}</div>
              )}
              {sorted.slice(0, 12).map(b => (
                <div key={b.batch_id} className={`v-fade-in group flex items-center hover:bg-page ${removing === b.batch_id ? 'v-row-out' : ''}`}>
                  <button className="flex-1 min-w-0 text-left px-3.5 py-2.5" onClick={() => void handleSelectBatch(b.batch_id)} data-testid="recent-item">
                    <span className="block text-[13.5px] text-ink truncate font-medium">{b.batch_name}</span>
                    <span className="block text-[12px] text-faint">{formatDate(b.created_at)}{b.batch_id === activeBatchId ? ' · last opened' : ''}</span>
                  </button>
                  {selecting === b.batch_id
                    ? <span className="v-spin mr-3" />
                    : (
                      <button className="v-ib sm mr-1.5 opacity-0 group-hover:opacity-100 focus:opacity-100" aria-label={`Delete ${b.batch_name}`} title="Delete" onClick={() => setToDelete(b)}>
                        <Trash2 />
                      </button>
                    )}
                </div>
              ))}
            </div>
          </section>
        </div>
      </main>

      <Dialog open={!!toDelete} onClose={() => setToDelete(null)}>
        <h3>Delete “{toDelete?.batch_name}”?</h3>
        <p>The workspace, its table, scenarios and conversation are removed for good.</p>
        <div className="da">
          <button className="v-btn sec" onClick={() => setToDelete(null)}>Cancel</button>
          <button className="v-btn danger" onClick={() => void confirmDelete()} disabled={deleting}>{deleting ? <span className="v-spin" /> : 'Delete workspace'}</button>
        </div>
      </Dialog>
    </div>
  );
}
