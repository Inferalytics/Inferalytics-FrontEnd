import { Check, ChevronRight } from 'lucide-react';
import type { PipelinePhase } from '../../types';
import { useWorkspacePhase } from './StatusPill';

/** The four steps the user sees, and the stages of the pipeline each one covers. */
const STEPS: { label: string; phases: PipelinePhase[] }[] = [
  { label: 'Design', phases: ['idle', 'design'] },
  { label: 'Add data', phases: ['data', 'prepare'] },
  { label: 'Goals', phases: ['configure'] },
  { label: 'Model', phases: ['optimise', 'result'] },
];

/** Where the workspace is: Design → Add data → Goals → Model, with the current step highlighted. */
export default function StepBar({ busy }: { busy?: boolean }) {
  const phase = useWorkspacePhase(busy);
  const cur = STEPS.findIndex(s => s.phases.includes(phase));
  const finished = phase === 'result';
  return (
    <ol className="v-stepbar" aria-label="Workspace steps" data-testid="step-bar">
      {STEPS.map((s, i) => {
        const done = i < cur || (finished && i === cur);
        const now = i === cur && !finished;
        return (
          <li key={s.label} className={done ? 'done' : now ? 'now' : ''} aria-current={now ? 'step' : undefined}>
            {i > 0 && <ChevronRight className="sep" aria-hidden="true" />}
            <span className="dot" aria-hidden="true">{done ? <Check /> : i + 1}</span>
            {s.label}
          </li>
        );
      })}
    </ol>
  );
}
