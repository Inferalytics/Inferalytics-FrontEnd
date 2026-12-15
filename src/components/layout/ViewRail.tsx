import { useLayoutEffect, useRef, useState } from 'react';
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
  scenarios: 'optimiser', 'ips-engine': 'optimiser', workspace: 'results',
};

export const VIEWS = [
  { id: 'table', label: 'Table', icon: Table2, route: 'conversation', hint: 'The table you are building' },
  { id: 'results', label: 'Results', icon: BarChart3, route: 'world-model', hint: 'Where the change comes from' },
  { id: 'scenarios', label: 'Scenarios', icon: Layers, route: 'learning', hint: 'Compare the ways to reach a goal' },
  { id: 'forecast', label: 'Forecast', icon: TrendingUp, route: 'forecast', hint: 'Projections from your history' },
  { id: 'structure', label: 'Structure', icon: Network, route: 'dimensions', hint: 'Dimensions and relationships' },
  { id: 'optimiser', label: 'Optimiser', icon: Gauge, route: 'scenarios', hint: 'How the optimiser reached the target' },
] as const;

/** Pages reached from a menu or a link rather than the rail. */
export const PAGE_TITLE: Record<string, { label: string; hint: string }> = {
  setup: { label: 'Setup', hint: 'What to improve and over which periods' },
  blueprint: { label: 'Setup', hint: 'What to improve and over which periods' },
  batch: { label: 'Uploaded records', hint: 'The rows received from your files' },
};

export default function ViewRail({ focus, onFocus }: { focus: boolean; onFocus: () => void }) {
  const { tab } = useParams<{ tab: string }>();
  const navigate = useNavigate();
  const { activeBatchId } = useStore();
  const { dataRows, scenarioCount, forecastCount } = useWorkspaceProgress();
  const current = VIEW_OF_TAB[tab ?? 'conversation'] ?? 'table';

  const count: Record<string, number> = {
    results: scenarioCount,
    scenarios: scenarioCount,
    forecast: forecastCount,
    structure: dataRows,
    optimiser: scenarioCount,
  };

  // Tinted highlight that slides from the old view to the new one
  const railRef = useRef<HTMLDivElement>(null);
  const [ind, setInd] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const rail = railRef.current;
    if (!rail) return;
    const measure = () => {
      const on = rail.querySelector<HTMLElement>('.v-ri.on');
      if (on) setInd({ x: on.offsetLeft, y: on.offsetTop, w: on.offsetWidth, h: on.offsetHeight });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(rail);
    return () => ro.disconnect();
  }, [current]);

  return (
    <nav className="v-views flex flex-row sm:flex-col gap-2 w-full sm:w-[64px] shrink-0" aria-label="Views" data-tip-side="left">
      <div ref={railRef} className={`v-rail flex-1 sm:flex-none ${ind ? 'has-ind' : ''}`} role="tablist">
        {ind && <span className="ind" aria-hidden="true" data-testid="rail-ind" style={{ transform: `translate(${ind.x}px, ${ind.y}px)`, width: ind.w, height: ind.h }} />}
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
