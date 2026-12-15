import React from 'react';
import { Check, ChevronDown, ArrowRight } from 'lucide-react';
import { useStore } from '../../store/useStore';
import { Menu } from '../v4/Menu';
import { useWorkspaceProgress } from './useWorkspaceProgress';
import { useGo, chooseData, type View } from '../../lib/links';
import type { PipelinePhase } from '../../types';

const STEPS: { phase: Exclude<PipelinePhase, 'idle'>; label: string; now: string; desc: string; view: View }[] = [
  { phase: 'design', label: 'Design the table', now: 'Designing the table', desc: 'Rows, units and years, shaped in the conversation', view: 'structure' },
  { phase: 'data', label: 'Add real data', now: 'Adding real data', desc: 'Upload a file, use web research or keep estimates', view: 'records' },
  { phase: 'prepare', label: 'Prepare', now: 'Preparing the data', desc: 'Vectorise and aggregate for the engine', view: 'setup' },
  { phase: 'configure', label: 'Set the goal', now: 'Set your goal', desc: 'Growth target, strategy and locked rows', view: 'optimiser' },
  { phase: 'optimise', label: 'Build the model', now: 'Building the model', desc: 'Newton-Raphson finds values that reach the goal', view: 'results' },
  { phase: 'result', label: 'World model ready', now: 'Model ready', desc: 'Results, scenarios and comparisons', view: 'scenarios' },
];

/**
 * Which step the open workspace is on. Falls back to what the workspace already holds when the
 * live phase was not set this session: one that already has a model is "ready" unless a new goal
 * is being set or built right now. Shared by the pill and the sidebar's progress line.
 */
export function useWorkspacePhase(busy?: boolean): PipelinePhase {
  const { pipelinePhase, datasetDesign } = useStore();
  const hasModel = useWorkspaceProgress().scenarioCount > 0;
  const live = pipelinePhase && pipelinePhase !== 'idle' ? pipelinePhase : null;
  return hasModel && !busy && live !== 'configure' && live !== 'optimise'
    ? 'result'
    : live ?? (hasModel ? 'result' : datasetDesign ? (datasetDesign.status === 'approved' ? 'data' : 'design') : 'idle');
}

/** The one thing to do next at each step. The view tabs are for moving around; this is for moving on. */
type Next = { label: string; act: (go: ReturnType<typeof useGo>) => void };
const NEXT: Record<PipelinePhase, Next> = {
  idle: { label: 'Describe it in the conversation', act: () => useStore.getState().setLeftSidebarOpen(true) },
  design: { label: 'Review the table', act: go => go('table') },
  data: { label: 'Choose where the data comes from', act: go => { go('table'); requestAnimationFrame(chooseData); } },
  prepare: { label: 'See the data being prepared', act: go => go('setup') },
  configure: { label: 'Set your goal', act: go => go('table') },
  optimise: { label: 'Watch the model being built', act: go => go('results') },
  result: { label: 'Open the results', act: go => go('results') },
};

export default function StatusPill({ busy }: { busy?: boolean }) {
  const go = useGo();
  const phase = useWorkspacePhase(busy);
  const { scenarioCount } = useWorkspaceProgress();
  const cur = STEPS.findIndex(s => s.phase === phase);
  const done = phase === 'result';
  const label = phase === 'idle' ? 'Start in the conversation' : STEPS[cur].now;
  const tone = done ? 'green' : phase === 'configure' ? 'amber' : '';

  return (
    <Menu
      width={320}
      trigger={({ toggle }) => (
        <button className={`v-pill ${tone} ${busy ? 'busy' : ''}`} onClick={toggle} aria-haspopup="dialog" title="Progress and next step" data-testid="status-pill">
          <span className="v-segs" aria-hidden="true">
            {STEPS.map((s, i) => <i key={s.phase} className={i < cur || done ? 'done' : i === cur ? 'cur' : ''} />)}
          </span>
          <span key={label} className="v-fade-in">{label}</span>
          <ChevronDown />
        </button>
      )}
    >
      {close => {
        const next = NEXT[phase];
        return (
          <div className="p-1">
            <div className="v-mh">Progress</div>
            <ol className="flex flex-col gap-0.5" aria-label="Steps">
              {STEPS.map((s, i) => {
                const isDone = i < cur || done;
                const isCur = i === cur && !done;
                return (
                  <li key={s.phase} className={`flex gap-2.5 px-2 py-1.5 rounded-md ${isCur ? 'bg-tint' : ''}`} aria-current={isCur ? 'step' : undefined} data-testid={`step-${s.phase}`}>
                    <span className={`mt-0.5 w-5 h-5 rounded-full grid place-items-center text-[11px] font-bold shrink-0 ${
                      isDone ? 'bg-[#E6F5EE] text-ok' : isCur ? 'bg-btn text-white' : 'bg-line2 text-faint'}`}>
                      {isDone ? <Check className="w-3 h-3" /> : i + 1}
                    </span>
                    <span className="min-w-0">
                      <span className={`block text-[13px] ${isCur ? 'font-semibold text-ink' : isDone ? 'text-ink' : 'text-ink-muted'}`}>{s.label}</span>
                      <span className="block text-[12px] text-faint leading-snug">{s.desc}</span>
                    </span>
                  </li>
                );
              })}
            </ol>
            <div className="v-msep" />
            <div className="flex flex-col gap-1 p-1">
              <button className="v-btn primary sm w-full justify-center" onClick={() => { close(); next.act(go); }} data-testid="next-step">
                {next.label}<ArrowRight />
              </button>
              {done && scenarioCount > 1 && (
                <button className="v-btn ghost sm w-full justify-center" onClick={() => { close(); go('scenarios'); }}>
                  Compare the {scenarioCount} scenarios
                </button>
              )}
            </div>
          </div>
        );
      }}
    </Menu>
  );
}
