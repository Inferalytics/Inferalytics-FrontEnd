import { ExternalLink, Globe } from 'lucide-react';
import { fmtNum } from '../../v4/format';
import { looksWrong, type WebValue } from '../../../lib/webReview';
import { confidenceLevel, CONFIDENCE_NOTE } from '../../../lib/runInfo';
import { decideWebValues, stopWebLookup, useWebLookup } from '../../../lib/webLookup';

/** Above the table while values are looked up on the web, and afterwards to decide which ones to use. */
export default function WebValues({ batchId, busy }: { batchId: string; busy: boolean }) {
  const lookup = useWebLookup(s => (s.lookup?.batchId === batchId ? s.lookup : null));
  if (!lookup) return null;

  if (lookup.phase === 'running') {
    return (
      <div className="v-fade-in shrink-0 px-4 py-2.5 border-b border-line bg-tint flex items-center gap-3 text-[13px] text-ink" role="status" data-testid="web-running">
        <span className="v-spin shrink-0" />
        <span className="flex-1 min-w-0 truncate">Looking on the web{lookup.metric ? <>: <b>{lookup.metric}</b></> : '…'} <span className="text-ink-muted">· {lookup.done} of {lookup.total} rows done</span></span>
        <button className="v-btn sec sm" onClick={stopWebLookup} data-testid="web-stop">Stop</button>
      </div>
    );
  }

  const { values } = lookup;
  const chosen = values.filter(v => v.use).length;
  const toggle = (v: WebValue) => useWebLookup.setState({ lookup: { ...lookup, values: values.map(x => (x.dimension === v.dimension ? { ...x, use: !x.use } : x)) } });
  return (
    <section className="v-fade-in shrink-0 border-b border-[#F0D9B5] bg-[#FFFAF1] px-4 py-3 text-[13px] text-ink" aria-label="Values found on the web" data-testid="web-review">
      <div className="flex items-start gap-2.5">
        <Globe className="h-4 w-4 mt-0.5 text-ink-muted shrink-0" />
        <div>
          <b>Check the web values before they are used</b>
          <p className="text-ink-muted mt-0.5">They are read from search results and can be a different figure. Open the source if you are not sure.</p>
        </div>
      </div>
      <ul className="mt-2 max-h-[220px] overflow-y-auto custom-scrollbar">
        {values.map(v => (
          <li key={v.dimension} className="flex items-center gap-x-3 gap-y-0.5 flex-wrap py-1.5 border-t border-[#F3E6CF] first:border-t-0">
            <label className="flex items-center gap-2 cursor-pointer min-w-[200px] flex-1">
              <input type="checkbox" checked={v.use} onChange={() => toggle(v)} disabled={busy} className="accent-[#0E6BD8]" />
              <span className="font-semibold">{v.name}</span><span className="text-ink-muted">{v.periodLabel}</span>
            </label>
            <span className="tabular-nums">{v.before === null ? 'empty' : fmtNum(v.before)} → <b>{fmtNum(v.value)}</b> {v.unit}</span>
            {looksWrong(v.before, v.value) && <span className="v-tag amber">Very different</span>}
            <Confidence c={v.confidence} />
            {v.url
              ? <a href={v.url} target="_blank" rel="noopener noreferrer" className="text-btn inline-flex items-center gap-1 max-w-[240px] hover:underline" title={v.source}><span className="truncate">{v.source}</span><ExternalLink className="h-3 w-3 shrink-0" /></a>
              : <span className="text-ink-muted truncate max-w-[240px]" title={v.source}>{v.source}</span>}
          </li>
        ))}
      </ul>
      <div className="flex gap-2 mt-2">
        <button className="v-btn primary sm" disabled={busy || !chosen} onClick={() => decideWebValues(values)} data-testid="web-use">{chosen === values.length ? 'Use these values' : `Use ${chosen} of ${values.length}`}</button>
        <button className={`v-btn sm ${chosen ? 'ghost' : 'primary'}`} disabled={busy} onClick={() => decideWebValues(values.map(v => ({ ...v, use: false })))} data-testid="web-keep">Keep my values</button>
      </div>
    </section>
  );
}

/** High / Medium / Low, never the raw score; Low is amber because it needs checking. */
function Confidence({ c }: { c: number | null | undefined }) {
  const level = confidenceLevel(c);
  if (!level) return null;
  return <span className={`v-tag ${level === 'Low' ? 'amber' : ''}`} title={CONFIDENCE_NOTE[level]} data-testid="web-confidence">{level} confidence</span>;
}
