import React, { useEffect, useState } from 'react';
import { ArrowRight, Check, FileText, Sparkles, Table2, Upload } from 'lucide-react';
import { useStore } from '../../../store/useStore';
import { useUi } from '../../../store/useUi';
import api from '../../../api';
import { pickFile, tell, useGo } from '../../../lib/links';
import { parsePeriod, periodLabel } from '../../../lib/periods';
import { toast } from '../../v4/Toast';

const PERIOD_TYPE: Record<string, string> = { Day: 'daily', Week: 'weekly', Month: 'monthly', Quarter: 'quarterly', Year: 'yearly' };
const NAME_OF_TYPE: Record<string, string> = { monthly: 'Month', quarterly: 'Quarter', yearly: 'Year' };

/** Setup: what to improve, over which periods, split by what, and the files behind it. */
export default function SetupPanel() {
  const go = useGo();
  const { setup, toggleSegment, toggleParameter, setFocalPoint, setTimeGranularity, activeBatchId, datasetDesign, records } = useStore();
  const busy = useUi(s => s.busy);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const [start, end] = setup.timeRange.split(' → ').map(s => s?.trim());
  const detected = start && end ? parsePeriod(start)?.type : undefined;
  const granularity = detected ? NAME_OF_TYPE[detected] : setup.timeGranularity;

  // The range the server uses for forecasts; only asked for once there is data
  const hasData = records?.batchId === activeBatchId && records.rows.length > 0;
  const [serverRange, setServerRange] = useState<{ batch: string; start: string; end: string } | null>(null);
  useEffect(() => {
    if (!hasData || !activeBatchId) return;
    let off = false;
    api.getDataTime().then(r => { if (!off && r.data?.batch_id === activeBatchId) setServerRange({ batch: activeBatchId, start: r.data.start_time, end: r.data.end_time }); }).catch(() => { /* not set yet */ });
    return () => { off = true; };
  }, [hasData, activeBatchId]);

  const saveRange = async (name: string) => {
    if (!start || !end) return true;
    setSaving(true);
    try {
      await api.ensureBatch(activeBatchId);
      await api.setDataTime(start.replace(' ', '_'), end.replace(' ', '_'), PERIOD_TYPE[name] ?? 'quarterly');
      return true;
    } catch {
      toast('Could not save the setup. Please try again.', { tone: 'err' });
      return false;
    } finally {
      setSaving(false);
    }
  };
  const save = async () => {
    if (!(await saveRange(granularity))) return;
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };
  const send = () => {
    tell(`Use this setup. Target metric: ${setup.focalPoint}. Periods: ${start && end ? `${periodLabel(start)} to ${periodLabel(end)}, ` : ''}by ${granularity.toLowerCase()}. Split by: ${setup.segments.join(', ') || 'nothing yet'}. Variables: ${setup.parameters.join(', ') || 'not chosen yet'}.`);
    go('table');
  };

  const missing = [!setup.focalPoint?.trim() && 'a target metric', setup.segments.length === 0 && 'how to split it', setup.parameters.length === 0 && 'a variable'].filter(Boolean) as string[];
  // Suggestions only help while the data has not answered the question itself
  const segments = hasData && setup.segments.length ? setup.segments : [...new Set([...setup.segments, 'Region', 'Product line', 'Category'])];
  const variables = hasData && setup.parameters.length ? setup.parameters : [...new Set([...setup.parameters, 'Revenue', 'Cost', 'Gross margin'])];

  return (
    <div className="w-full max-w-[860px] mx-auto flex flex-col gap-4 pb-10" data-testid="setup-view">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h2 className="v-h">Setup</h2>
          <div className="v-sec-s mt-0.5">What to improve, over which periods and split by what{hasData ? '. Filled in from your data.' : ''}</div>
        </div>
        <div className="flex gap-2 flex-wrap">
          <button className="v-btn ghost sm" onClick={() => go('structure')}>Structure<ArrowRight /></button>
          <button className="v-btn sec sm" onClick={() => void save()} disabled={saving || !start}>{saving ? <span className="v-spin" /> : saved ? <><Check />Saved</> : 'Save'}</button>
        </div>
      </div>

      <section className="v-card divide-y divide-line2">
        <Field title="Target metric" note="The result you want to improve">
          <input className="v-input w-full" value={setup.focalPoint} onChange={e => setFocalPoint(e.target.value)} placeholder="For example: Revenue" aria-label="Target metric" />
          {!setup.focalPoint && (
            <div className="flex items-center gap-1.5 mt-2 text-[12.5px] text-faint"><Sparkles className="h-3.5 w-3.5" />
              {['Revenue growth', 'Cost reduction'].map(s => <button key={s} className="v-chip" onClick={() => setFocalPoint(s)}>{s}</button>)}
            </div>
          )}
        </Field>
        <Field title="Periods" note="The span of your history">
          {detected ? (
            <div className="text-[13.5px] text-ink">
              {periodLabel(start)} to {periodLabel(end)}, by {granularity.toLowerCase()}
              {serverRange?.batch === activeBatchId && <div className="text-[12px] text-faint mt-0.5">Forecasts use {periodLabel(serverRange.start)} to {periodLabel(serverRange.end)}</div>}
            </div>
          ) : (
            <div className="v-seg" role="group" aria-label="Period length">
              {Object.keys(PERIOD_TYPE).map(t => <button key={t} aria-pressed={t === granularity} disabled={saving} onClick={() => { setTimeGranularity(t); void saveRange(t); }}>{t}</button>)}
            </div>
          )}
        </Field>
        <Field title="Split by" note="Groups to compare"><Picks items={segments} on={setup.segments} toggle={toggleSegment} /></Field>
        <Field title="Variables" note="Numbers to plan and forecast"><Picks items={variables} on={setup.parameters} toggle={toggleParameter} /></Field>
      </section>

      <section className="v-card p-4" data-testid="setup-sources">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <div className="v-sec-h">Your files</div>
            <div className="v-sec-s">{setup.sources.length ? 'What this workspace was built from' : 'No data yet. CSV, Excel, Word or JSON.'}</div>
          </div>
          <button className="v-btn sec sm" onClick={pickFile} disabled={busy} data-testid="setup-upload"><Upload />Add a file</button>
        </div>
        {setup.sources.length > 0 && (
          <ul className="mt-3 flex flex-col">
            {setup.sources.map((src, i) => {
              const own = src.name === 'dataset_design.json';
              return (
                <li key={i} className="flex items-center gap-3 py-2 border-t border-line2 first:border-t-0 text-[13px]">
                  {own ? <Table2 className="h-4 w-4 text-navy shrink-0" /> : <FileText className="h-4 w-4 text-navy shrink-0" />}
                  <span className="min-w-0 flex-1"><span className="block text-ink truncate">{own ? 'Your approved table' : src.name}</span><span className="text-[12px] text-faint">{src.rows.toLocaleString('en-US')} rows</span></span>
                  <button className="v-btn ghost sm" onClick={() => (own ? go('table') : go('records'))}>{own ? 'Open table' : 'See records'}</button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {!datasetDesign && (
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <span className="text-[13px] text-ink-muted">{missing.length ? `Still needed: ${missing.join(', ')}.` : 'Ready. The advisor builds a table from this.'}</span>
          <button className="v-btn primary" disabled={missing.length > 0 || busy} onClick={send}>Send to the advisor<ArrowRight /></button>
        </div>
      )}
    </div>
  );
}

function Field({ title, note, children }: { title: string; note: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-x-5 gap-y-2 p-4">
      <div><div className="text-[13.5px] font-semibold text-ink">{title}</div><div className="text-[12px] text-faint">{note}</div></div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

function Picks({ items, on, toggle }: { items: string[]; on: string[]; toggle: (s: string) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {items.map(s => {
        const sel = on.includes(s);
        return <button key={s} aria-pressed={sel} onClick={() => toggle(s)} className={`v-chip ${sel ? '!border-btn !text-btn !bg-tint' : ''}`}>{sel && <Check />}{s}</button>;
      })}
    </div>
  );
}
