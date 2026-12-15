import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Check, Download, FileText, Upload } from 'lucide-react';
import { useStore } from '../../../store/useStore';
import { useUi } from '../../../store/useUi';
import api from '../../../api';
import type { PopulatedDataRecord } from '../../../types/api';
import { columnsOf } from '../../../lib/columns';
import { pickFile, useGo } from '../../../lib/links';
import { parsePeriod, periodLabel } from '../../../lib/periods';
import { toast } from '../../v4/Toast';

const SOURCE: Record<string, string> = { file: 'Your file', web: 'Web data', user: 'Your value', estimated: 'Estimate', interpolated: 'Interpolated', derived: 'Calculated' };
const DESIGN = 'dataset_design.json';

/** Records: the rows the server holds for this workspace, one file at a time. */
export default function BatchPanel() {
  const go = useGo();
  const busy = useUi(s => s.busy);
  const { activeBatchId, records: latest } = useStore();
  const [got, setGot] = useState<{ batch: string; list: PopulatedDataRecord[]; failed?: boolean } | null>(null);
  const [pickedId, setPickedId] = useState<number | null>(null);
  const [tries, setTries] = useState(0);
  const [hidden, setHidden] = useState<string[]>([]);

  // Read again when the workspace changes or a sync brings newer data
  useEffect(() => {
    if (!activeBatchId) return;
    let off = false;
    api.retrieveData()
      .then(r => { if (!off) setGot({ batch: activeBatchId, list: !r.data?.batch_id || r.data.batch_id === activeBatchId ? r.data?.records ?? [] : [] }); })
      .catch(err => { if (!off) setGot({ batch: activeBatchId, list: [], failed: err?.response?.status !== 404 }); });
    return () => { off = true; };
  }, [activeBatchId, latest, tries]);

  const here = got?.batch === activeBatchId ? got : null;
  const list = useMemo(() => here?.list ?? [], [here]);
  const record = list.find(r => r.id === pickedId) ?? list[list.length - 1];
  const rows = useMemo(() => (Array.isArray(record?.data_content) ? record.data_content : []), [record]);
  const columns = useMemo(() => columnsOf(rows[0]).filter(k => !k.startsWith('_')), [rows]);
  const withSource = rows.some(r => typeof r._source_type === 'string');
  const shown = columns.filter(c => !hidden.includes(c));
  const nameOf = (r: PopulatedDataRecord) => (r.file_name === DESIGN ? 'Approved table' : r.file_name);
  const cell = (v: unknown) => (v == null ? '' : typeof v === 'number' ? v.toLocaleString('en-US', { maximumFractionDigits: 4 }) : parsePeriod(String(v)) ? periodLabel(String(v)) : String(v));
  const sourceOf = (r: Record<string, unknown>) => [SOURCE[String(r._source_type)] ?? r._source_type, r._source_name].filter(Boolean).join(' · ');

  const exportCsv = () => {
    const quote = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [[...shown, ...(withSource ? ['Source'] : [])], ...rows.map(r => [...shown.map(c => r[c]), ...(withSource ? [sourceOf(r)] : [])])].map(l => l.map(quote).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `inferalytics_${nameOf(record).replace(/\.[^.]+$/, '').replace(/\s+/g, '_').toLowerCase()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast('Exported the records to CSV');
  };

  return (
    <div className="w-full flex flex-col gap-4 pb-6" data-testid="records-view">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h2 className="v-h">Uploaded records</h2>
          <div className="v-sec-s mt-0.5">{record ? `${rows.length.toLocaleString('en-US')} rows · ${columns.length} columns, as the engine reads them` : 'The rows received from your files'}</div>
        </div>
        <div className="flex gap-2 flex-wrap">
          <button className="v-btn ghost sm" onClick={() => go('structure')}>Structure<ArrowRight /></button>
          <button className="v-btn ghost sm" onClick={pickFile} disabled={busy}><Upload />Add a file</button>
          {rows.length > 0 && <button className="v-btn sec sm" onClick={exportCsv} data-testid="records-export"><Download />Export</button>}
        </div>
      </div>

      {!here ? (
        <div className="v-stg flex items-center justify-center py-20" style={{ animationDelay: '150ms' }} role="status" aria-label="Loading records"><span className="v-spin" style={{ width: 24, height: 24, borderWidth: 3 }} /></div>
      ) : !record ? (
        <div className="flex flex-col items-center justify-center text-center py-20 gap-2" data-testid="records-empty">
          <div className="w-12 h-12 rounded-xl bg-tint text-btn grid place-items-center mb-1"><FileText className="h-6 w-6" /></div>
          <div className="text-[17px] font-semibold text-ink">{here.failed ? 'Could not load the records' : 'No records yet'}</div>
          <p className="text-[13.5px] text-ink-muted max-w-sm">{here.failed ? 'The server did not answer. Try again in a moment.' : 'Add a CSV, Excel or JSON file, or approve the table you built in the conversation.'}</p>
          {here.failed
            ? <button className="v-btn primary mt-2" onClick={() => setTries(n => n + 1)}>Try again</button>
            : <button className="v-btn primary mt-2" onClick={pickFile}><Upload />Add a file</button>}
        </div>
      ) : (
        <>
          {list.length > 1 && (
            <div className="v-seg self-start flex-wrap" role="group" aria-label="File">
              {list.map((r, i) => (
                <button key={r.id} aria-pressed={r.id === record.id} onClick={() => { setPickedId(r.id); setHidden([]); }}>
                  {nameOf(r)}{list.filter(o => o.file_name === r.file_name).length > 1 ? ` (${list.slice(0, i + 1).filter(o => o.file_name === r.file_name).length})` : ''}
                </button>
              ))}
            </div>
          )}
          {columns.length > 1 && (
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Columns">
              <span className="text-[12px] text-faint mr-1">Columns</span>
              {columns.map(c => {
                const on = !hidden.includes(c);
                return <button key={c} aria-pressed={on} className={`v-chip ${on ? '!border-btn !text-btn !bg-tint' : ''}`} disabled={on && shown.length === 1} onClick={() => setHidden(h => (on ? [...h, c] : h.filter(x => x !== c)))}>{on && <Check />}{c}</button>;
              })}
            </div>
          )}
          <div key={record.id} className="v-fade-in v-card overflow-auto custom-scrollbar max-h-[calc(100vh-290px)]">
            <table className="w-full text-[13px] tabular-nums">
              <thead className="sticky top-0 bg-[#F8FAFD] z-[1]">
                <tr className="text-[12px] text-faint">
                  <th className="text-right font-semibold px-3 py-2 w-12">#</th>
                  {shown.map(c => <th key={c} className={`font-semibold px-3 py-2 whitespace-nowrap ${typeof rows[0]?.[c] === 'number' ? 'text-right' : 'text-left'}`}>{c}</th>)}
                  {withSource && <th className="text-left font-semibold px-3 py-2">Source</th>}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i} className="border-t border-line2">
                    <td className="px-3 py-1.5 text-right text-faint">{i + 1}</td>
                    {shown.map(c => <td key={c} className={`px-3 py-1.5 whitespace-nowrap text-ink ${typeof r[c] === 'number' ? 'text-right' : ''}`}>{cell(r[c])}</td>)}
                    {withSource && <td className="px-3 py-1.5 text-ink-muted whitespace-nowrap">{sourceOf(r)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
