import React from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { useStore } from '../../store/useStore';
import { Menu } from '../v4/Menu';
import { useWorkspaceProgress } from './useWorkspaceProgress';
import { useGo, type View } from '../../lib/links';
import type { PipelinePhase } from '../../types';

const STEPS: { phase: Exclude<PipelinePhase, 'idle'>; label: string; now: string; desc: string; view: View }[] = [
  { phase: 'design', label: 'Design the table', now: 'Designing the table', desc: 'Rows, units and years, shaped in the conversation', view: 'structure' },
  { phase: 'data', label: 'Add real data', now: 'Adding real data', desc: 'Upload a file, use web research or keep estimates', view: 'records' },
  { phase: 'prepare', label: 'Prepare', now: 'Preparing the data', desc: 'Vectorise and aggregate for the engine', view: 'setup' },
  { phase: 'configure', label: 'Set the goal', now: 'Set your goal', desc: 'Growth target, strategy and locked rows', view: 'optimiser' },
  { phase: 'optimise', label: 'Build the model', now: 'Building the model', desc: 'Newton-Raphson finds values that reach the goal', view: 'results' },
  { phase: 'result', label: 'World model ready', now: 'Model ready', desc: 'Results, scenarios and comparisons', view: 'scenarios' },
];

export default function StatusPill({ busy }: { busy?: boolean }) {
  const go = useGo();
  const { pipelinePhase, datasetDesign } = useStore();
  const hasModel = useWorkspaceProgress().scenarioCount > 0;
  // Fall back to what the workspace already holds when the live phase was not set this session
  // A workspace that already has a model is "ready" unless a new goal is being set or built right now
  const live = pipelinePhase && pipelinePhase !== 'idle' ? pipelinePhase : null;
  const phase: PipelinePhase = hasModel && !busy && live !== 'configure' && live !== 'optimise'
    ? 'result'
    : live ?? (hasModel ? 'result' : datasetDesign ? (datasetDesign.status === 'approved' ? 'data' : 'design') : 'idle');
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
      {close => (
        <div className="p-1">
          <div className="v-mh">Progress</div>
          <ol className="flex flex-col gap-0.5">
            {STEPS.map((s, i) => {
              const isDone = i < cur || done;
              const isCur = i === cur && !done;
              return (
                <li key={s.phase}>
                  <button
                    className={`w-full text-left flex gap-2.5 px-2 py-1.5 rounded-md ${isCur ? 'bg-tint' : ''} ${isDone || isCur ? 'cursor-pointer hover:bg-tint' : ''}`}
                    disabled={!isDone && !isCur}
                    onClick={() => { close(); go(isCur && s.phase !== 'optimise' ? 'table' : s.view); }}
                    data-testid={`step-${s.phase}`}
                  >
                  <span className={`mt-0.5 w-5 h-5 rounded-full grid place-items-center text-[11px] font-bold shrink-0 ${
                    isDone ? 'bg-[#E6F5EE] text-ok' : isCur ? 'bg-btn text-white' : 'bg-line2 text-faint'}`}>
                    {isDone ? <Check className="w-3 h-3" /> : i + 1}
                  </span>
                  <span className="min-w-0">
                    <span className={`block text-[13px] ${isCur ? 'font-semibold text-ink' : isDone ? 'text-ink' : 'text-ink-muted'}`}>{s.label}</span>
                    <span className="block text-[12px] text-faint leading-snug">{s.desc}</span>
                  </span>
                  </button>
                </li>
              );
            })}
          </ol>
          <div className="px-2 pt-2 pb-1 text-[12px] text-faint">Click a step to see it. Changes happen in the conversation.</div>
        </div>
      )}
    </Menu>
  );
}
