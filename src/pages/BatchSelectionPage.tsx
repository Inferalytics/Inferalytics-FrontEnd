import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, AlertCircle, Sparkles, TrendingUp, DollarSign, Activity, Search, Paperclip, Upload, FileText, X, Trash2 } from 'lucide-react';
import { AccountMenu } from '../components/layout/TopBar';
import { Dialog } from '../components/v4/Menu';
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

// Curated starter templates with executive data models
const STARTER_WORKSPACES = [
  {
    id: 'starter-healthcare',
    name: 'Healthcare Macroeconomic Outlook (2020–2030)',
    desc: 'CMS & BEA Historical Actuals, Personal Healthcare Projections, GDP Deflators & Price Indices',
    icon: Activity,
    badge: 'CMS / BEA Baseline',
    highlight: '$7.36T Projections',
  },
  {
    id: 'starter-growth',
    name: 'SaaS Revenue Growth & 12% Expansion Model',
    desc: 'Total ARR scaling, Enterprise Tier Expansion, Net Dollar Retention (NDR) & Churn Reduction',
    icon: TrendingUp,
    badge: 'Growth Model',
    highlight: '12% Annual Target',
  },
  {
    id: 'starter-cost',
    name: 'Operating Cost Optimization & Margin Structure',
    desc: 'OpEx discipline, R&D vs S&M Allocation, Gross Margin % Expansion & Free Cash Flow',
    icon: DollarSign,
    badge: 'Cost Discipline',
    highlight: '85.2% Margin Goal',
  },
  {
    id: 'starter-pricing',
    name: 'Price Elasticity & Inflation Sensitivity',
    desc: 'Average Selling Price (ASP), Contract Volume Retention, Price Sensitivity & CPI-U Deflator',
    icon: Sparkles,
    badge: 'Price Sensitivity',
    highlight: '-0.62 Elasticity',
  },
];

export default function BatchSelectionPage() {
  const navigate = useNavigate();
  const { createBatchApi, switchBatchApi, deleteBatchApi, batches: storeBatches, setVisualTable, resetTableData } = useStore();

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
    setSelecting(starter.id);
    try {
      let createdId = '';
      if (createBatchApi) {
        createdId = await createBatchApi(starter.name);
      } else {
        const res = await api.createBatch(starter.name);
        createdId = res.data.batch_id;
        await api.switchBatch(createdId);
      }

      // Configure starter visual table
      if (starter.id === 'starter-healthcare') {
        resetTableData();
      } else if (starter.id === 'starter-growth') {
        setVisualTable({
          years: {
            historical: ['2020', '2021', '2022'],
            projected: ['2023', '2024', '2025', '2026', '2027', '2028', '2029', '2030']
          },
          growthMultiplier: 1.12,
          activeScenarioName: '12% Annual Growth Trajectory (2020–2030)',
          rows: [
            {
              id: 'arr_total',
              name: 'Total Annual Recurring Revenue (ARR)',
              section: 'Revenue & Bookings ($M)',
              unit: '$M',
              isCurrency: true,
              values: {
                '2020': 42.5, '2021': 54.8, '2022': 68.2, '2023': 76.4,
                '2024': 85.6, '2025': 95.8, '2026': 107.3, '2027': 120.2,
                '2028': 134.6, '2029': 150.8, '2030': 168.9
              }
            },
            {
              id: 'arr_ent',
              name: 'Enterprise Tier ARR',
              section: 'Revenue & Bookings ($M)',
              unit: '$M',
              isCurrency: true,
              values: {
                '2020': 24.1, '2021': 32.5, '2022': 41.0, '2023': 46.8,
                '2024': 53.4, '2025': 60.8, '2026': 69.4, '2027': 79.1,
                '2028': 90.2, '2029': 102.8, '2030': 117.2
              }
            },
            {
              id: 'ndr',
              name: 'Net Dollar Retention (NDR) %',
              section: 'Key Performance Ratios',
              unit: '%',
              isCurrency: false,
              values: {
                '2020': 114.2, '2021': 116.5, '2022': 118.0, '2023': 119.5,
                '2024': 121.0, '2025': 122.4, '2026': 123.8, '2027': 125.0,
                '2028': 126.2, '2029': 127.5, '2030': 128.8
              }
            },
            {
              id: 'churn',
              name: 'Gross Logo Churn Rate %',
              section: 'Key Performance Ratios',
              unit: '%',
              isCurrency: false,
              values: {
                '2020': 6.8, '2021': 6.2, '2022': 5.8, '2023': 5.4,
                '2024': 5.0, '2025': 4.7, '2026': 4.4, '2027': 4.2,
                '2028': 4.0, '2029': 3.8, '2030': 3.6
              }
            }
          ]
        });
      } else if (starter.id === 'starter-cost') {
        setVisualTable({
          years: {
            historical: ['2020', '2021', '2022'],
            projected: ['2023', '2024', '2025', '2026', '2027', '2028', '2029', '2030']
          },
          growthMultiplier: 0.95,
          activeScenarioName: 'Operating Cost Optimization (2020–2030)',
          rows: [
            {
              id: 'opex',
              name: 'Total Operating Expenses (OpEx)',
              section: 'Operating Expenses ($M)',
              unit: '$M',
              isCurrency: true,
              values: {
                '2020': 38.2, '2021': 46.5, '2022': 55.4, '2023': 52.6,
                '2024': 49.8, '2025': 47.3, '2026': 45.0, '2027': 43.2,
                '2028': 41.5, '2029': 40.0, '2030': 38.6
              }
            },
            {
              id: 'gross_margin',
              name: 'Gross Margin %',
              section: 'Margin & Profitability',
              unit: '%',
              isCurrency: false,
              values: {
                '2020': 71.4, '2021': 73.0, '2022': 74.8, '2023': 76.5,
                '2024': 78.2, '2025': 79.8, '2026': 81.2, '2027': 82.5,
                '2028': 83.6, '2029': 84.5, '2030': 85.2
              }
            }
          ]
        });
      } else if (starter.id === 'starter-pricing') {
        setVisualTable({
          years: {
            historical: ['2020', '2021', '2022'],
            projected: ['2023', '2024', '2025', '2026', '2027', '2028', '2029', '2030']
          },
          growthMultiplier: 1.05,
          activeScenarioName: 'Price Elasticity & Inflation Outlook (2020–2030)',
          rows: [
            {
              id: 'asp',
              name: 'Average Selling Price (ASP) ($/mo)',
              section: 'Pricing & Unit Metrics',
              unit: '$',
              isCurrency: true,
              values: {
                '2020': 450.0, '2021': 480.0, '2022': 520.0, '2023': 565.0,
                '2024': 610.0, '2025': 655.0, '2026': 705.0, '2027': 760.0,
                '2028': 815.0, '2029': 875.0, '2030': 940.0
              }
            },
            {
              id: 'elasticity',
              name: 'Price Elasticity Coefficient (e)',
              section: 'Elasticity & Sensitivity',
              unit: 'Index',
              isCurrency: false,
              values: {
                '2020': -0.72, '2021': -0.68, '2022': -0.65, '2023': -0.62,
                '2024': -0.60, '2025': -0.58, '2026': -0.56, '2027': -0.55,
                '2028': -0.54, '2029': -0.52, '2030': -0.51
              }
            }
          ]
        });
      }

      navigate(`/dashboard/conversation${createdId ? `?batch=${createdId}` : ''}`);
    } catch {
      navigate('/dashboard/conversation');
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
      await deleteBatchApi(toDelete.batch_id);
      setBatches(prev => prev.filter(b => b.batch_id !== toDelete.batch_id));
      setToDelete(null);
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
            <div className="mb-2 inline-flex items-center gap-2 h-7 pl-2.5 pr-1 rounded-md border border-[#A9DCC3] bg-[#F6FCF9] text-[12.5px] text-[var(--file)]">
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
              {starting ? <span className="v-spin" /> : null}Start<ArrowRight />
            </button>
          </div>
        </div>
        {startError && <div className="mt-3 text-[13px] text-err flex items-center gap-1.5"><AlertCircle className="h-4 w-4" />{startError}</div>}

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
              <span className="text-[12px] text-faint">Real structured data, ready to explore</span>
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
                    <span className="text-[12px] text-btn font-semibold mt-1">{st.highlight}</span>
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
              <form onSubmit={handleCreateBatch} className="flex gap-1.5 mb-2.5">
                <input className="v-input" autoFocus placeholder="Workspace name" value={newBatchName} onChange={e => setNewBatchName(e.target.value)} disabled={creating} />
                <button className="v-btn primary sm !h-[34px]" disabled={creating || !newBatchName.trim()}>{creating ? <span className="v-spin" /> : 'Create'}</button>
              </form>
            )}
            {createError && <div className="mb-2 text-[12.5px] text-err">{createError}</div>}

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
                <div key={b.batch_id} className="group flex items-center hover:bg-page">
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
