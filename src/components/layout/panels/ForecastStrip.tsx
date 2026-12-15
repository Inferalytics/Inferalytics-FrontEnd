import React from 'react';
import { ArrowRight, TrendingUp } from 'lucide-react';
import { useStore } from '../../../store/useStore';
import { useGo } from '../../../lib/links';
import { periodLabel } from '../../../lib/periods';
import { fmtNum, fmtPct, pctNum } from '../../v4/format';

/** One line about the workspace's newest forecast, for the screens that show what a goal does. */
export default function ForecastStrip() {
  const go = useGo();
  const f = useStore(s => (s.latestForecast?.batch_id === s.activeBatchId ? s.latestForecast : null));
  if (!f?.target_time) return null;
  return (
    <div className="v-card px-4 py-3 flex items-center gap-x-5 gap-y-2 flex-wrap text-[13px]" data-testid="forecast-strip">
      <span className="flex items-center gap-2 font-semibold text-ink"><TrendingUp className="h-4 w-4 text-navy" />Forecast for {periodLabel(f.target_time)}</span>
      {f.outdated
        ? <span className="text-ink-muted">Out of date: your table has changed since it was worked out</span>
        : <span><b className="tabular-nums">{fmtNum(f.forecasted_value)}</b>{f.predicted_growth_rate_percentage && ` · ${fmtPct(pctNum(f.predicted_growth_rate_percentage))}`}<span className="text-ink-muted"> · where the history is heading without a goal</span></span>}
      <button className="v-btn ghost sm ml-auto" onClick={() => go('forecast')} data-testid="strip-open">{f.outdated ? 'Run it again' : 'Open forecast'}<ArrowRight /></button>
    </div>
  );
}
