import { useRef } from 'react';
import { useStore } from '../../store/useStore';
import { useSwap } from '../../lib/motion';
import { useTab } from '../../lib/links';
import { toast } from '../v4/Toast';
import VisualTableWorkspace from './panels/VisualTableWorkspace';
import SetupPanel from './panels/SetupPanel';
import BuildPanel from './panels/BuildPanel';
import BatchPanel from './panels/BatchPanel';
import OptimisePanel from './panels/OptimisePanel';
import WorldModelPage from './panels/WorldModelPage';
import ForecastPage from './panels/ForecastPage';
import ScenariosPage from './panels/ScenariosPage';

/** Tab order, so switching views animates in the direction you moved. */
const VIEW_ORDER = ['table', 'results', 'scenarios', 'forecast', 'structure', 'optimiser', 'setup', 'records'] as const;

export default function CenterPanel() {
  const tab = useTab();
  const activeBatchId = useStore(s => s.activeBatchId);
  const triggerToast = (msg: string) => toast(msg);

  // A new view rises in (or drops in when going back up the rail); a new workspace fades up
  const viewRef = useRef<HTMLDivElement>(null);
  useSwap(viewRef, tab, VIEW_ORDER);
  useSwap(viewRef, activeBatchId);

  const isConversation = tab === 'table';
  // views that manage their own scrolling and side panels
  const fullBleed = !['forecast', 'setup', 'records'].includes(tab);

  return (
    <div className={`flex-1 h-full min-h-0 relative ${
      fullBleed ? 'overflow-hidden flex flex-col' : 'v-end overflow-y-auto custom-scrollbar p-4 sm:p-6'
    }`}>
      <div ref={viewRef} className={`relative z-10 w-full ${fullBleed ? 'h-full flex flex-col min-h-0' : 'min-h-full flex flex-col justify-between'}`}>
        {isConversation && (
          <VisualTableWorkspace
            onWhatIfPrompt={(prompt) => {
              window.dispatchEvent(new CustomEvent('advisor-send-message', { detail: prompt }));
            }}
            triggerToast={triggerToast}
          />
        )}
        {tab === 'structure' && <BuildPanel />}
        {tab === 'optimiser' && <OptimisePanel />}
        {tab === 'results' && <WorldModelPage />}
        {tab === 'forecast' && <ForecastPage />}
        {tab === 'scenarios' && <ScenariosPage />}
        {tab === 'records' && <BatchPanel />}
        {tab === 'setup' && <SetupPanel />}
      </div>
    </div>
  );
}
