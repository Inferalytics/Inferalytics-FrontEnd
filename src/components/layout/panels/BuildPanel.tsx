import React, { useMemo, useState } from 'react';
import { ArrowRight, BarChart3, FileText, Lock, MessageSquare, Network, Settings2, Table2, X } from 'lucide-react';
import { useStore } from '../../../store/useStore';
import { usePresence } from '../../../lib/motion';
import { useGo } from '../../../lib/links';
import { AskButton } from '../../v4/AskButton';
import { parsePeriod } from '../../../lib/periods';
import { growthOf, tableModel, type TableRow } from '../../../lib/tableModel';
import { STATUS_LABEL } from '../../../lib/datasetDesign';
import DraggableCanvas, { type CanvasEdge, type CanvasNode } from '../../v4/DraggableCanvas';
import { treeRows } from '../../v4/ResultsViews';
import { fmtNum, fmtPct } from '../../v4/format';

type SNode = CanvasNode & { kind: 'group' | 'input' | 'derived'; title: string; note: string; row?: TableRow };
const W = 220, H = 60, GAP = 14;
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Structure: the rows of the table, how they feed each other, and the growth already in the data. */
export default function BuildPanel() {
  const go = useGo();
  const { datasetDesign, records, activeBatchId, worldModels, syncing } = useStore();
  const rowsHere = records?.batchId === activeBatchId ? records.rows : null;
  const model = useMemo(() => tableModel(datasetDesign, rowsHere ?? []), [datasetDesign, rowsHere]);
  const [open, setOpen] = useState<{ batch: string; id: string } | null>(null);
  const openRow = (open?.batch === activeBatchId && model?.rows.find(r => r.id === open.id)) || null;
  const panel = usePresence(openRow, 200, (a, b) => a?.id === b?.id);

  // Rows that the latest scenario has a result for link to it
  const solved = useMemo(() => {
    const latest = worldModels.filter(w => w.batch_id === activeBatchId).sort((a, b) => b.scenario_number - a.scenario_number)[0];
    return new Map((latest?.world_model_tree ? treeRows(latest.world_model_tree) : []).map(r => [r.label, r]));
  }, [worldModels, activeBatchId]);

  const { nodes, edges } = useMemo(() => {
    const ns: SNode[] = [], es: CanvasEdge[] = [];
    if (!model) return { nodes: ns, edges: es };
    const inputs = model.rows.filter(r => !r.derived), derived = model.rows.filter(r => r.derived);
    const groups = [...new Set(inputs.map(r => r.group))];
    const note = (r: TableRow) => r.formula ? `= ${r.formula}` : [r.unit, !r.optimised && 'context only'].filter(Boolean).join(' · ') || 'Input';
    let y = 0;
    groups.forEach(g => {
      const mine = inputs.filter(r => r.group === g);
      const top = y;
      mine.forEach(r => {
        ns.push({ id: r.id, kind: 'input', x: 290, y, w: W, h: H, label: r.name, title: r.name, note: note(r), row: r });
        es.push({ from: `g:${g}`, to: r.id, color: '#C5D0E3', width: 1.4 });
        y += H + GAP;
      });
      ns.push({ id: `g:${g}`, kind: 'group', x: 0, y: (top + y - GAP - H) / 2, w: W, h: H, label: `Group ${g}`, title: g, note: `${mine.length} row${mine.length === 1 ? '' : 's'}` });
      y += GAP;
    });
    // Calculated rows sit to the right of what they are calculated from
    const depth = new Map<string, number>(inputs.map(r => [r.id, 0]));
    const byId = new Map(model.rows.map(r => [r.id, r]));
    const depthOf = (r: TableRow, seen: string[] = []): number => {
      if (depth.has(r.id)) return depth.get(r.id)!;
      if (seen.includes(r.id)) return 1;
      const d = 1 + Math.max(0, ...r.inputs.map(i => byId.get(i)).filter(x => !!x).map(x => depthOf(x!, [...seen, r.id])));
      depth.set(r.id, d);
      return d;
    };
    const taken = new Map<number, number>();
    derived.map(r => ({ r, d: depthOf(r) })).sort((a, b) => a.d - b.d).forEach(({ r, d }) => {
      const from = r.inputs.map(i => ns.find(n => n.id === i)).filter(n => !!n);
      const want = from.length ? from.reduce((a, n) => a + n!.y, 0) / from.length : 0;
      const at = Math.max(want, taken.get(d) ?? -Infinity);
      taken.set(d, at + H + GAP);
      ns.push({ id: r.id, kind: 'derived', x: 290 + d * 290, y: at, w: W, h: H, label: `${r.name}, calculated`, title: r.name, note: note(r), row: r });
      from.forEach(n => es.push({ from: n!.id, to: r.id, color: '#7FA9E0', width: 2 }));
    });
    return { nodes: ns, edges: es };
  }, [model]);

  if (!model) {
    return syncing && !rowsHere ? (
      <div className="v-stg flex-1 flex items-center justify-center py-20" style={{ animationDelay: '150ms' }} role="status" aria-label="Loading structure"><span className="v-spin" style={{ width: 24, height: 24, borderWidth: 3 }} /></div>
    ) : (
      <div className="flex-1 flex flex-col items-center justify-center text-center py-20 gap-2" data-testid="structure-empty">
        <div className="w-12 h-12 rounded-xl bg-tint text-btn grid place-items-center mb-1"><Network className="h-6 w-6" /></div>
        <div className="text-[17px] font-semibold text-ink">No structure yet</div>
        <p className="text-[13.5px] text-ink-muted max-w-sm">Describe your table in the conversation or start from a file. Its rows, and how they feed each other, show up here.</p>
        <button className="v-btn primary mt-2" onClick={() => go('table')}>Go to the table<ArrowRight /></button>
      </div>
    );
  }

  const yearly = model.periods.length > 0 && parsePeriod(model.periods[0].key)?.type === 'yearly';
  const derivedCount = model.rows.filter(r => r.derived).length;
  const select = (id: string) => setOpen({ batch: activeBatchId, id });

  return (
    <div className="flex h-full min-h-0" data-testid="structure-view">
      <div className="v-end flex-1 min-w-0 overflow-y-auto custom-scrollbar px-5 pt-4 pb-10 flex flex-col gap-4 [&>*]:shrink-0" style={{ containerType: 'inline-size' }}>
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="min-w-0">
            <h2 className="v-h">Structure</h2>
            <div className="v-sec-s mt-0.5">
              {model.rows.length} rows over {model.periods.length} {yearly ? 'years' : 'periods'}
              {derivedCount > 0 && ` · ${derivedCount} calculated from the others`}
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button className="v-btn ghost sm" onClick={() => go('records')}><FileText />Uploaded records</button>
            <button className="v-btn ghost sm" onClick={() => go('setup')}><Settings2 />Setup</button>
            <button className="v-btn primary sm" onClick={() => go('optimiser')}>Open optimiser<ArrowRight /></button>
          </div>
        </div>

        <DraggableCanvas<SNode>
          layoutKey={`structure:${activeBatchId}`}
          nodes={nodes}
          edges={edges}
          selectedId={openRow?.id}
          height={420}
          label="How the rows feed each other"
          onOpen={n => { if (!n.row) return 'stay'; select(n.row.id); }}
          renderNode={(n, { selected }) => (
            <>
              <rect className="box" width={n.w} height={n.h} rx={9} fill={n.kind === 'group' ? '#F4F7FC' : '#fff'} stroke={selected ? '#1076E1' : '#C5D0E3'} strokeWidth={selected ? 2 : 1} strokeDasharray={n.row && !n.row.optimised && n.kind === 'input' ? '5 4' : undefined} />
              {n.kind === 'derived' && <rect width={4} height={n.h - 16} x={0} y={8} rx={2} fill="#1076E1" />}
              <text x={12} y={25} fontSize="12.5" fontWeight={700} fill="#0D1640">{clip(n.title, 28)}</text>
              <text x={12} y={44} fontSize="11.5" fill="#6F7A97">{clip(n.note, 33)}</text>
            </>
          )}
        />

        <div className="v-card overflow-hidden" data-testid="growth-table">
          <div className="px-4 pt-3 pb-2">
            <div className="v-sec-h">Growth already in the data</div>
            <div className="v-sec-s">From the first to the last filled period, before any goal. Click a row for details.</div>
          </div>
          <div className="overflow-x-auto custom-scrollbar">
            <table className="w-full text-[13px] tabular-nums">
              <thead>
                <tr className="text-[12px] text-faint border-y border-line2 bg-[#F8FAFD]">
                  <th className="text-left font-semibold px-4 py-2 sticky left-0 bg-[#F8FAFD] min-w-[170px]">Row</th>
                  {model.periods.map(p => <th key={p.key} className="text-right font-semibold px-3 py-2 whitespace-nowrap">{p.label}</th>)}
                  <th className="text-right font-semibold px-3 py-2 whitespace-nowrap">Total</th>
                  <th className="text-right font-semibold px-4 py-2 whitespace-nowrap">Per {yearly ? 'year' : 'period'}</th>
                </tr>
              </thead>
              <tbody>
                {model.rows.map(r => {
                  const g = growthOf(r.values);
                  const tone = (v: number) => (v >= 0 ? 'text-btn' : 'text-[#B8561F]');
                  return (
                    <tr key={r.id} className={`border-t border-line2 first:border-t-0 cursor-pointer hover:bg-[#F8FAFD] ${openRow?.id === r.id ? 'bg-tint' : ''}`} onClick={() => select(r.id)}>
                      <td className="px-4 py-2 sticky left-0 bg-inherit text-ink"><button className="text-left font-medium cursor-pointer" onClick={e => { e.stopPropagation(); select(r.id); }}>{r.name}</button>{r.derived && <span className="text-faint text-[12px]"> · calculated</span>}</td>
                      {r.values.map((v, i) => <td key={model.periods[i].key} className="px-3 py-2 text-right text-ink-muted">{v == null ? '—' : fmtNum(v)}</td>)}
                      <td className={`px-3 py-2 text-right font-semibold ${g ? tone(g.total) : 'text-faint'}`}>{g ? fmtPct(g.total) : '—'}</td>
                      <td className={`px-4 py-2 text-right ${g?.perPeriod != null ? tone(g.perPeriod) : 'text-faint'}`}>{g?.perPeriod != null ? fmtPct(g.perPeriod) : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {panel.shown && (() => {
        const r = panel.shown;
        const g = growthOf(r.values);
        const result = solved.get(r.name);
        const feeds = model.rows.filter(o => o.inputs.includes(r.id));
        const from = r.inputs.map(i => model.rows.find(o => o.id === i)).filter(o => !!o);
        return (
          <aside className={`v-insp ${panel.closing ? 'closing' : ''} w-[340px] max-w-full shrink-0 border-l border-line bg-white flex flex-col min-h-0`} aria-label="Row details" data-testid={panel.closing ? undefined : 'structure-row'}>
            <div className="h-[50px] shrink-0 flex items-center gap-2 pl-4 pr-2 border-b border-line2">
              <b className="flex-1 truncate text-[14px]">{r.name}</b>
              <button className="v-ib sm" onClick={() => setOpen(null)} aria-label="Close details"><X /></button>
            </div>
            <div key={r.id} className="v-fade-in flex-1 overflow-y-auto custom-scrollbar p-4 flex flex-col gap-4 text-[13px]">
              <div className="text-ink-muted">In <b className="text-ink">{r.group}</b>{r.unit && <> · {r.unit}</>}{r.formula && <> · = {r.formula}</>}</div>
              {g && <div>Grew <b className="tabular-nums">{fmtPct(g.total)}</b> over the table{g.perPeriod != null && <>, about {fmtPct(g.perPeriod)} a {yearly ? 'year' : 'period'}</>}.</div>}
              {result ? (
                <div className="rounded-[10px] border border-line px-3 py-2.5">
                  <div className="v-label">Latest scenario</div>
                  <div className="text-[15px] font-semibold tabular-nums mt-0.5">{fmtNum(result.original)} → {fmtNum(result.final)} <span className={result.fixed ? 'text-faint' : 'text-btn'}>{fmtPct(result.changePct)}</span></div>
                  {result.fixed && <div className="text-[12px] text-ink-muted flex items-center gap-1 mt-0.5"><Lock className="h-3 w-3" />Locked, so it did not change</div>}
                </div>
              ) : !r.derived && !r.optimised && <div className="text-ink-muted">Context only: the optimiser leaves this row alone.</div>}
              <div className="flex gap-2 flex-wrap">
                {model.source === 'design' && <button className="v-btn sec sm" onClick={() => go('table', { row: r.name })}><Table2 />Show in the table</button>}
                {result && <button className="v-btn sec sm" onClick={() => go('results', { row: r.name })} data-testid="structure-result"><BarChart3 />See its result</button>}
                <AskButton className="v-btn ghost sm" icon={<MessageSquare />} message={`What drives ${r.name}?`} title={`Asks: What drives ${r.name}?`}>Ask about it</AskButton>
              </div>
              {from.length > 0 && <Linked title="Calculated from" rows={from as TableRow[]} onPick={select} />}
              {feeds.length > 0 && <Linked title="Feeds" rows={feeds} onPick={select} />}
              <div>
                <div className="v-sec-h mb-1">Values</div>
                <table className="w-full tabular-nums text-[12.5px]"><tbody>
                  {r.values.map((v, i) => (
                    <tr key={model.periods[i].key} className="border-t border-line2 first:border-t-0">
                      <td className="py-1.5 text-ink-muted">{model.periods[i].label}</td>
                      <td className="py-1.5 text-right font-semibold">{v == null ? '—' : fmtNum(v)}</td>
                      <td className="py-1.5 pl-3 text-right text-faint">{r.statuses[i] ? STATUS_LABEL[r.statuses[i]!] : ''}</td>
                    </tr>
                  ))}
                </tbody></table>
              </div>
            </div>
          </aside>
        );
      })()}
    </div>
  );
}

function Linked({ title, rows, onPick }: { title: string; rows: TableRow[]; onPick: (id: string) => void }) {
  return (
    <div>
      <div className="v-sec-h mb-1.5">{title}</div>
      <div className="flex gap-1.5 flex-wrap">{rows.map(r => <button key={r.id} className="v-chip" onClick={() => onPick(r.id)}>{r.name}</button>)}</div>
    </div>
  );
}
