import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Area, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Activity, AlertTriangle, BarChart3, GitCompare, RotateCcw, Table2, Target, TrendingUp } from 'lucide-react';
import { getForecastPageCache, setForecastPageCache, useStore } from '../../../store/useStore';
import api from '../../../api';
import type { ForecastScenarioResult, ForecastScenariosResponse } from '../../../types/api';
import { useSwap } from '../../../lib/motion';
import { runShort, runTitle } from '../../../lib/runInfo';
import { useGo } from '../../../lib/links';
import { AskButton, AskMenu } from '../../v4/AskButton';
import { periodLabel, periodsAfter } from '../../../lib/periods';
import { caseName, comparedWith, historyOf, isOutdated, leadForecast, newestForecasts, periodsAhead, type HistoryPoint } from '../../../lib/forecasts';
import { fmtNum, fmtPct } from '../../v4/format';

const CASE: Record<string, { color: string; text: string; note: string }> = {
  Aggressive: { color: '#7B55D6', text: '#6342BD', note: 'The trend speeds up' },
  'Base Case': { color: '#0E6BD8', text: '#0E6BD8', note: 'The trend continues' },
  Conservative: { color: '#0E9F8E', text: '#0B7D70', note: 'The trend fades' },
};
const OTHER = { color: '#0E6BD8', text: '#0E6BD8', note: '' };
const styleOf = (name: string) => CASE[name] ?? OTHER;
const FORECAST_VIEWS = ['forecast', 'compare'] as const;

/** A forecast with the growth that its own numbers give, next to the period it is compared with. */
interface Shown { s: ForecastScenarioResult; name: string; growth: number | null; against: string; outdated: boolean }

export default function ForecastPage() {
  const go = useGo();
  const [params, setParams] = useSearchParams();
  const view = params.get('view') === 'compare' ? 'compare' : 'forecast';
  const { activeBatchId, pipelineStage, forecastScenarios, stored, worldModels } = useStore();
  const [got, setGot] = useState<{ batch: string; data: ForecastScenariosResponse | null; failed?: boolean } | null>(null);
  const [tries, setTries] = useState(0);

  // A finished run leaves its reply here, so the page does not have to ask again
  const cached = pipelineStage === null ? getForecastPageCache() : null;
  useEffect(() => () => setForecastPageCache(null), []);
  useEffect(() => {
    if (!activeBatchId) return;
    let off = false;
    api.getForecastScenarios()
      .then(data => { if (!off) setGot({ batch: activeBatchId, data }); })
      .catch(err => { if (!off) setGot({ batch: activeBatchId, data: null, failed: err?.response?.status !== 404 }); });
    return () => { off = true; };
  }, [activeBatchId, forecastScenarios, stored, tries]);

  const here = got?.batch === activeBatchId ? got : null;
  const data = here?.data ?? cached;
  const history = useMemo(() => (data ? historyOf(data) : []), [data]);
  const shown = useMemo<Shown[]>(() => newestForecasts(Array.isArray(data?.scenarios) ? data.scenarios : []).map(s => ({
    s, name: caseName(s),
    growth: s.comparison_value ? (s.forecasted_value / s.comparison_value - 1) * 100 : null,
    against: periodLabel(comparedWith(s, history) ?? s.comparison_period ?? ''),
    outdated: isOutdated(s, history),
  })), [data, history]);

  const bodyRef = useRef<HTMLDivElement>(null);
  useSwap(bodyRef, view, FORECAST_VIEWS);

  if (pipelineStage === 'forecast') return <Running />;
  if (!here && !cached) {
    return <div className="v-stg flex items-center justify-center min-h-[50vh]" style={{ animationDelay: '150ms' }} role="status" aria-label="Loading forecasts"><span className="v-spin" style={{ width: 24, height: 24, borderWidth: 3 }} /></div>;
  }
  if (!shown.length) return <Empty failed={!!here?.failed} retry={() => setTries(n => n + 1)} />;

  const setView = (v: string) => setParams(prev => { const next = new URLSearchParams(prev); next.set('view', v); return next; }, { replace: true });
  const periods = [...new Set(shown.map(f => f.s.target_period))];
  const outdated = shown.filter(f => f.outdated);
  const leader = leadForecast(shown.map(f => f.s))!;
  const lead = shown.find(f => f.s === leader)!;
  const span = periods.length === 1 ? periodLabel(periods[0]) : `${periodLabel(periods[0])} to ${periodLabel(periods[periods.length - 1])}`;

  return (
    <div className="flex flex-col gap-4 pb-6 w-full max-w-[1100px] mx-auto" style={{ containerType: 'inline-size' }} data-testid="forecast-view">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h2 className="v-h">Forecast</h2>
          <div className="v-sec-s mt-0.5">{span}{history.length > 0 && `, from ${periodLabel(history[0].period)} to ${periodLabel(history[history.length - 1].period)}`}</div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button className="v-btn ghost sm" onClick={() => go('table')}><Table2 />Table</button>
          {worldModels.some(w => w.batch_id === activeBatchId) && <button className="v-btn ghost sm" onClick={() => go('results')} data-testid="fc-to-results"><BarChart3 />Goal results</button>}
          <div className="v-seg" role="group" aria-label="Forecast view">
            <button aria-pressed={view === 'forecast'} onClick={() => setView('forecast')} data-testid="fc-results"><Activity />Forecast</button>
            <button aria-pressed={view === 'compare'} onClick={() => setView('compare')} data-testid="fc-compare"><GitCompare />Compare</button>
          </div>
        </div>
      </div>

      {outdated.length > 0 && (
        <div className="v-card px-4 py-3 flex items-center gap-x-4 gap-y-2 flex-wrap text-[13px] !border-[#F0D9B5] !bg-[#FFFAF1]" role="status" data-testid="forecast-outdated">
          <AlertTriangle className="h-4 w-4 text-[#B25E00] shrink-0" />
          <span className="flex-1 min-w-[240px] text-ink">
            {outdated.length === shown.length ? 'This forecast does' : `${outdated.length} of these forecasts do`} not match your table any more. {outdated.length === shown.length ? 'It was' : 'They were'} worked out from {fmtNum(outdated[0].s.comparison_value)}, while the last period in your table totals {fmtNum(history[history.length - 1].value)}.
          </span>
          <AskButton className="v-btn primary sm" icon={<RotateCcw />} message={`Run all three forecast scenarios for ${periodLabel(outdated[0].s.target_period)}`} testId="forecast-rerun">Run it again</AskButton>
        </div>
      )}

      <div ref={bodyRef}>
        {view === 'compare'
          ? <Compare shown={shown} periods={periods} />
          : <Results shown={shown} lead={lead} history={history} data={data!} periods={periods} />}
      </div>
    </div>
  );
}

function Results({ shown, lead, history, data, periods }: { shown: Shown[]; lead: Shown; history: HistoryPoint[]; data: ForecastScenariosResponse; periods: string[] }) {
  const names = [...new Set(shown.map(f => f.name))];
  const last = history[history.length - 1];
  const points = useMemo(() => {
    const list: Record<string, string | number | null>[] = history.map(h => ({ period: periodLabel(h.period), hist: h.value }));
    // forecasts made from other numbers are not joined to the history
    if (list.length) shown.forEach(f => { if (!f.outdated) list[list.length - 1][f.name] = last.value; });
    periodsAhead(history, periods).forEach(p => {
      const at: Record<string, string | number | null> = { period: periodLabel(p) };
      shown.filter(f => periodLabel(f.s.target_period) === at.period).forEach(f => { at[f.name] = f.s.forecasted_value; });
      list.push(at);
    });
    return list;
  }, [history, shown, periods, last]);

  const same = shown.filter(f => f.s.target_period === lead.s.target_period);
  const low = same.reduce((a, b) => (b.s.forecasted_value < a.s.forecasted_value ? b : a));
  const high = same.reduce((a, b) => (b.s.forecasted_value > a.s.forecasted_value ? b : a));
  const meta = data.metadata as { method?: string; captures?: string[]; smoothing_params?: string } | undefined;
  const runs = data.scenarios?.length ?? 0;
  const next = (last ? periodsAfter(last.period, 5) : []).map(p => {
    const label = periodLabel(p);
    const done = shown.filter(f => !f.outdated && periodLabel(f.s.target_period) === label).length;
    return { label, note: done >= 3 ? 'Run it again' : done ? `${done} of 3 cases so far` : undefined, message: `Run all three forecast scenarios for ${label}` };
  });

  return (
    <div className="flex flex-col gap-4">
      <div className="v-kpis" data-testid="forecast-kpis">
        <Kpi k={`${lead.name}, ${periodLabel(lead.s.target_period)}`} v={fmtNum(lead.s.forecasted_value)} s={lead.outdated ? 'Out of date' : lead.growth != null ? `${fmtPct(lead.growth)} on ${lead.against}` : 'Nothing to compare with'} />
        {same.length > 1 && <Kpi k="Range" v={`${fmtNum(low.s.forecasted_value)} to ${fmtNum(high.s.forecasted_value)}`} s={`${low.name} to ${high.name}`} />}
        {last && <Kpi k={`Last period, ${periodLabel(last.period)}`} v={fmtNum(last.value)} s="Total from your table" />}
        <Kpi k="Method" v={meta?.method ?? 'Holt-Winters'} s={`Learns ${(meta?.captures ?? ['Level', 'Trend', 'Seasonality']).map(c => c.toLowerCase()).join(', ')}`} />
      </div>

      <div className="v-card overflow-hidden">
        <div className="px-4 pt-3 flex items-center justify-between gap-3 flex-wrap">
          <div className="v-sec-h">Timeline</div>
          <div className="flex items-center gap-4 text-[12px] text-ink-muted flex-wrap">
            {history.length > 0 && <Key color="#8A94AD">History</Key>}
            {names.map(n => <Key key={n} color={styleOf(n).color}>{n}</Key>)}
          </div>
        </div>
        <div className="h-[280px] px-3 pb-2 pt-2" data-testid="forecast-chart">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={points} margin={{ top: 16, right: 28, left: 4, bottom: 4 }}>
              <CartesianGrid stroke="#E9EEF6" vertical={false} />
              <XAxis dataKey="period" tick={{ fontSize: 11.5, fill: '#6F7A97' }} axisLine={false} tickLine={false} interval="preserveStartEnd" minTickGap={12} padding={{ left: 12, right: 12 }} />
              <YAxis tick={{ fontSize: 11.5, fill: '#6F7A97' }} axisLine={false} tickLine={false} tickFormatter={v => fmtNum(v)} width={56} />
              <Tooltip content={<Tip />} />
              {last && <ReferenceLine x={periodLabel(last.period)} stroke="#9DBCE6" strokeDasharray="4 3" />}
              <Area dataKey="hist" name="History" stroke="#8A94AD" strokeWidth={2} fill="#8A94AD" fillOpacity={0.08} dot={{ r: 3, fill: '#fff', stroke: '#8A94AD', strokeWidth: 2, fillOpacity: 1 }} isAnimationActive={false} />
              {names.map(n => <Line key={n} dataKey={n} name={n} stroke={styleOf(n).color} strokeWidth={2.2} dot={{ r: 4, fill: '#fff', stroke: styleOf(n).color, strokeWidth: 2.2 }} connectNulls isAnimationActive={false} />)}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="v-card overflow-hidden" data-testid="forecast-table">
        <div className="px-4 pt-3 pb-2 flex items-start justify-between gap-3 flex-wrap">
          <div>
            <div className="v-sec-h">All forecasts</div>
            <div className="v-sec-s">{runs > shown.length ? `The newest of ${runs} runs for every period and case` : 'One line for every period and case'}</div>
          </div>
          <div className="flex gap-2 flex-wrap">
            {!lead.outdated && lead.growth != null && <AskButton message={`Optimise to reach the ${periodLabel(lead.s.target_period)} forecast of ${fmtNum(lead.s.forecasted_value)}`} icon={<Target />} testId="forecast-as-goal">Use as the goal</AskButton>}
            {next.length > 0
              ? <AskMenu className="v-btn ghost sm" icon={<TrendingUp />} heading="Forecast three cases for" options={next} testId="forecast-another">Forecast another period</AskMenu>
              : <AskButton className="v-btn ghost sm" icon={<TrendingUp />} message="Run all three forecast scenarios for the next period" testId="forecast-another">Forecast the next period</AskButton>}
          </div>
        </div>
        <ForecastTable shown={shown} />
      </div>

      <p className="text-[12.5px] text-ink-muted max-w-[85ch]">
        Holt-Winters learns the level, trend and seasons of your history and weighs recent periods to keep its past errors small. Conservative lets the trend fade, Base Case carries it on and Aggressive speeds it up.
      </p>
    </div>
  );
}

function Compare({ shown, periods }: { shown: Shown[]; periods: string[] }) {
  const many = periods.length > 1;
  const ranked = [...shown].sort((a, b) => (many ? (b.growth ?? -Infinity) - (a.growth ?? -Infinity) : b.s.forecasted_value - a.s.forecasted_value));
  const best = ranked[0];
  if (shown.length < 2) {
    return (
      <div className="v-card p-6 text-center flex flex-col items-center gap-2" data-testid="forecast-compare-empty">
        <div className="text-[15px] font-semibold text-ink">Only one forecast so far</div>
        <p className="text-[13px] text-ink-muted max-w-sm">Run the conservative, base and aggressive cases to see how far apart they are.</p>
        <AskButton className="v-btn primary sm mt-1" icon={<TrendingUp />} message={`Run all three forecast scenarios for ${periodLabel(periods[0])}`} testId="forecast-all-three">Run all three</AskButton>
      </div>
    );
  }
  const max = Math.max(...ranked.map(f => Math.abs(f.s.forecasted_value)), 1);
  return (
    <div className="flex flex-col gap-4" data-testid="forecast-compare">
      <div className="v-card p-4">
        <div className="v-sec-h">{many ? `${best.name} for ${periodLabel(best.s.target_period)} grows the most` : `${best.name} is the highest for ${periodLabel(periods[0])}`}</div>
        <div className="v-sec-s">{many ? 'Ranked by growth, because the periods differ' : `${fmtNum(best.s.forecasted_value - ranked[ranked.length - 1].s.forecasted_value)} between the highest and the lowest`}</div>
        <div className="flex flex-col gap-2.5 mt-4">
          {ranked.map(f => (
            <div key={f.s.scenario_number} className="grid grid-cols-[minmax(110px,180px)_1fr_auto] items-center gap-3 text-[13px]">
              <span className="min-w-0"><span className="block font-medium text-ink truncate">{f.name}</span><span className="block text-[12px] text-faint truncate">{many ? periodLabel(f.s.target_period) : styleOf(f.name).note}</span></span>
              <span className="h-3 rounded-full bg-[#EEF2F9] overflow-hidden"><span className="block h-full rounded-full v-grow-x" style={{ width: `${(Math.abs(f.s.forecasted_value) / max) * 100}%`, background: styleOf(f.name).color }} /></span>
              <span className="text-right tabular-nums"><b>{fmtNum(f.s.forecasted_value)}</b>{f.growth != null && <span className="text-ink-muted"> · {fmtPct(f.growth)}</span>}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="v-card overflow-hidden"><ForecastTable shown={ranked} rank /></div>
    </div>
  );
}

function ForecastTable({ shown, rank }: { shown: Shown[]; rank?: boolean }) {
  return (
    <div className="overflow-x-auto custom-scrollbar">
      <table className="w-full text-[13px] tabular-nums">
        <thead>
          <tr className="text-[12px] text-faint border-y border-line2 bg-[#F8FAFD]">
            {rank && <th className="text-left font-semibold pl-4 py-2 w-10">#</th>}
            <th className="text-left font-semibold px-4 py-2">Period</th>
            <th className="text-left font-semibold px-3 py-2">Case</th>
            <th className="text-right font-semibold px-3 py-2">Forecast</th>
            <th className="text-right font-semibold px-3 py-2">Growth</th>
            <th className="text-right font-semibold px-3 py-2">Compared with</th>
            <th className="text-right font-semibold px-4 py-2">Run</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((f, i) => (
            <tr key={f.s.scenario_number} className="border-t border-line2 first:border-t-0">
              {rank && <td className="pl-4 py-2 text-faint">{i + 1}</td>}
              <td className="px-4 py-2 font-medium text-ink whitespace-nowrap">{periodLabel(f.s.target_period)}</td>
              <td className="px-3 py-2 whitespace-nowrap"><Key color={styleOf(f.name).color}>{f.name}</Key>{f.outdated && <span className="v-tag amber ml-2">Out of date</span>}</td>
              <td className="px-3 py-2 text-right font-semibold text-ink">{fmtNum(f.s.forecasted_value)}</td>
              <td className={`px-3 py-2 text-right font-semibold ${f.growth == null ? 'text-faint' : f.growth >= 0 ? 'text-btn' : 'text-[#B8561F]'}`}>{f.growth == null ? '—' : fmtPct(f.growth)}</td>
              <td className="px-3 py-2 text-right text-ink-muted whitespace-nowrap">{f.s.comparison_value == null ? '—' : `${fmtNum(f.s.comparison_value)}${f.outdated ? '' : ` in ${f.against}`}`}</td>
              <td className="px-4 py-2 text-right text-ink-muted whitespace-nowrap" title={runTitle(f.s.created_at)} data-testid="forecast-run">{runShort(f.s.created_at) ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const Kpi = ({ k, v, s }: { k: string; v: string; s: string }) => <div className="v-kpi"><div className="k">{k}</div><div className="v">{v}</div><div className="s">{s}</div></div>;
const Key = ({ color, children }: { color: string; children: React.ReactNode }) => <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ background: color }} />{children}</span>;

function Tip({ active, payload, label }: { active?: boolean; payload?: { dataKey: string; name: string; value: number | null; color: string }[]; label?: string }) {
  // on the last real period the case lines only start there, so just the history counts
  const hist = payload?.find(p => p.dataKey === 'hist' && p.value != null);
  const rows = hist ? [hist] : (payload ?? []).filter(p => p.value != null);
  if (!active || !rows.length) return null;
  return (
    <div className="bg-white border border-line shadow-lg rounded-[10px] px-3 py-2 text-[12px] min-w-[140px]">
      <div className="font-semibold text-ink mb-1">{label}</div>
      {rows.map(p => <div key={p.dataKey} className="flex items-center justify-between gap-4"><Key color={p.color}>{p.name}</Key><b className="tabular-nums">{fmtNum(Number(p.value))}</b></div>)}
    </div>
  );
}

function Running() {
  return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] gap-2 text-center" role="status" data-testid="forecast-running">
      <span className="v-spin mb-2" style={{ width: 28, height: 28, borderWidth: 3 }} />
      <div className="text-[17px] font-semibold text-ink">Working out the forecast</div>
      <p className="text-[13.5px] text-ink-muted max-w-sm">Learning the level, trend and seasons of your history, then projecting them forward.</p>
    </div>
  );
}

function Empty({ failed, retry }: { failed: boolean; retry: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] gap-2 text-center" data-testid="forecast-empty">
      <div className="w-12 h-12 rounded-xl bg-tint text-btn grid place-items-center mb-1"><Activity className="h-6 w-6" /></div>
      <div className="text-[17px] font-semibold text-ink">{failed ? 'Could not load the forecasts' : 'No forecast yet'}</div>
      <p className="text-[13.5px] text-ink-muted max-w-md">
        {failed ? 'The server did not answer. Try again in a moment.' : 'Ask for a future period in the conversation. The forecast projects your history forward three ways: cautious, expected and strong.'}
      </p>
      <div className="flex gap-2 flex-wrap justify-center mt-2">
        {failed ? <button className="v-btn primary sm" onClick={retry}>Try again</button> : <>
          <AskButton className="v-btn primary sm" icon={<TrendingUp />} message="Forecast the next period">Forecast the next period</AskButton>
          <AskButton message="Run all three forecast scenarios for the next period">Compare all three</AskButton>
        </>}
      </div>
    </div>
  );
}
