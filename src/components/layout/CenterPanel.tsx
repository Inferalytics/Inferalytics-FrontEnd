import { useRef } from 'react';
import { useParams } from 'react-router-dom';
import { useStore } from '../../store/useStore';
import { useSwap } from '../../lib/motion';
import { toast } from '../v4/Toast';
import VisualTableWorkspace from './panels/VisualTableWorkspace';
import SetupPanel from './panels/SetupPanel';
import BuildPanel from './panels/BuildPanel';
import BatchPanel from './panels/BatchPanel';
import OptimisePanel from './panels/OptimisePanel';
import WorldModelPage from './panels/WorldModelPage';
import ForecastPage from './panels/ForecastPage';
import ScenariosPage from './panels/ScenariosPage';

/** Rail order, so switching views animates in the direction you moved. */
const VIEW_ORDER = ['conversation', 'world-model', 'learning', 'forecast', 'dimensions', 'scenarios', 'setup', 'batch'] as const;

export default function CenterPanel() {
  const { tab } = useParams<{ tab: string }>();
  const activeBatchId = useStore(s => s.activeBatchId);
  const triggerToast = (msg: string) => toast(msg);

  // A new view rises in (or drops in when going back up the rail); a new workspace fades up
  const viewRef = useRef<HTMLDivElement>(null);
  useSwap(viewRef, tab ?? 'conversation', VIEW_ORDER);
  useSwap(viewRef, activeBatchId);

  const isConversation = !tab || tab === 'conversation';
  // views that manage their own scrolling and side panels
  const fullBleed = isConversation || !['forecast', 'setup', 'batch', 'blueprint'].includes(tab);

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
        {(tab === 'dimensions' || tab === 'ecr-build' || tab === 'ecr-batch') && <BuildPanel />}
        {(tab === 'scenarios' || tab === 'ips-engine') && <OptimisePanel />}
        {tab === 'world-model' && <WorldModelPage />}
        {tab === 'forecast' && <ForecastPage />}
        {tab === 'learning' && <ScenariosPage />}
        {tab === 'batch' && <BatchPanel />}
        {(tab === 'setup' || tab === 'blueprint') && <SetupPanel />}
      </div>
    </div>
  );
}
