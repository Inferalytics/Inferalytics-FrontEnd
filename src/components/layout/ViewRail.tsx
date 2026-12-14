import React from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Table2, BarChart3, Layers, TrendingUp, Network, Gauge, Maximize2, Minimize2 } from 'lucide-react';
import { useStore } from '../../store/useStore';
import { useWorkspaceProgress } from './useWorkspaceProgress';

/** Which rail item a route belongs to. */
export const VIEW_OF_TAB: Record<string, string> = {
  conversation: 'table',
  'world-model': 'results',
  learning: 'scenarios',
  forecast: 'forecast',
  dimensions: 'structure', blueprint: 'structure', 'ecr-build': 'structure', 'ecr-batch': 'structure', batch: 'structure', setup: 'structure',
  scenarios: 'optimiser', 'ips-engine': 'optimiser', workspace: 'optimiser',
};

export const VIEWS = [
  { id: 'table', label: 'Table', icon: Table2, route: 'conversation', hint: 'The table you are building' },
  { id: 'results', label: 'Results', icon: BarChart3, route: 'world-model', hint: 'Where the change comes from' },
  { id: 'scenarios', label: 'Scenarios', icon: Layers, route: 'learning', hint: 'Compare the ways to reach a goal' },
  { id: 'forecast', label: 'Forecast', icon: TrendingUp, route: 'forecast', hint: 'Projections from your history' },
  { id: 'structure', label: 'Structure', icon: Network, route: 'dimensions', hint: 'Dimensions and relationships' },
  { id: 'optimiser', label: 'Optimiser', icon: Gauge, route: 'scenarios', hint: 'How the optimiser reached the target' },
] as const;

export default function ViewRail({ focus, onFocus }: { focus: boolean; onFocus: () => void }) {
  const { tab } = useParams<{ tab: string }>();
  const navigate = useNavigate();
  const { activeBatchId, forecastScenarios, latestForecast } = useStore();
  const { dataRows, scenarioCount } = useWorkspaceProgress();
  const current = VIEW_OF_TAB[tab ?? 'conversation'] ?? 'table';

  const count: Record<string, number> = {
    results: scenarioCount,
    scenarios: scenarioCount,
    forecast: forecastScenarios.length || (latestForecast ? 1 : 0),
    structure: dataRows,
    optimiser: scenarioCount,
  };

  return (
    <nav className="v-views flex flex-row sm:flex-col gap-2 w-full sm:w-[64px] shrink-0" aria-label="Views">
      <div className="v-rail flex-1 sm:flex-none" role="tablist">
        {VIEWS.map(v => {
          const Icon = v.icon;
          const on = v.id === current;
          const empty = v.id !== 'table' && !count[v.id];
          return (
            <button
              key={v.id}
              role="tab"
              aria-selected={on}
              title={empty ? `${v.label} — fills in as you work` : v.hint}
              data-testid={`view-${v.id}`}
              className={`v-ri ${on ? 'on' : ''} ${empty && !on ? 'empty' : ''}`}
              onClick={() => navigate(`/dashboard/${v.route}${activeBatchId ? `?batch=${activeBatchId}` : ''}`)}
            >
              <span className="ic"><Icon /></span>
              <span className="l">{v.label}</span>
              {v.id === 'scenarios' && scenarioCount > 1 && <span className="new">{scenarioCount}</span>}
            </button>
          );
        })}
      </div>
      <div className="v-rail">
        <button className={`v-ri ${focus ? 'on' : ''}`} onClick={onFocus} title="Focus (F)" aria-pressed={focus} data-testid="focus-toggle">
          <span className="ic">{focus ? <Minimize2 /> : <Maximize2 />}</span>
          <span className="l">Focus</span>
        </button>
      </div>
    </nav>
  );
}
