import React, { useState } from 'react';
import { Check } from 'lucide-react';
import { useParams } from 'react-router-dom';
import VisualTableWorkspace from './panels/VisualTableWorkspace';
import SetupPanel from './panels/SetupPanel';
import BuildPanel from './panels/BuildPanel';
import BatchPanel from './panels/BatchPanel';
import OptimisePanel from './panels/OptimisePanel';
import WorldModelPage from './panels/WorldModelPage';
import ForecastPage from './panels/ForecastPage';
import ScenariosPage from './panels/ScenariosPage';

export default function CenterPanel() {
  const { tab } = useParams<{ tab: string }>();
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const triggerToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3000);
  };

  const isConversation = !tab || tab === 'conversation';
  // views that manage their own scrolling and side panels
  const fullBleed = isConversation || tab === 'world-model' || tab === 'learning';

  return (
    <div className={`flex-1 h-full min-h-0 relative ${
      fullBleed ? 'overflow-hidden flex flex-col' : 'overflow-y-auto custom-scrollbar p-4 sm:p-6'
    }`}>
      {toastMsg && (
        <div className="absolute top-4 left-1/2 -translate-x-1/2 z-50 v-toast">
          <Check className="h-4 w-4 text-white" />
          {toastMsg}
        </div>
      )}

      <div className={`relative z-10 w-full ${fullBleed ? 'h-full flex flex-col min-h-0' : 'min-h-full flex flex-col justify-between'}`}>
        {isConversation && (
          <VisualTableWorkspace
            onWhatIfPrompt={(prompt) => {
              window.dispatchEvent(new CustomEvent('advisor-send-message', { detail: prompt }));
            }}
            triggerToast={triggerToast}
          />
        )}
        {(tab === 'dimensions' || tab === 'blueprint' || tab === 'ecr-build' || tab === 'ecr-batch') && <BuildPanel />}
        {(tab === 'scenarios' || tab === 'ips-engine') && <OptimisePanel />}
        {tab === 'world-model' && <WorldModelPage />}
        {tab === 'forecast' && <ForecastPage />}
        {tab === 'learning' && <ScenariosPage />}
        {tab === 'batch' && <BatchPanel />}
        {tab === 'setup' && <SetupPanel />}
      </div>
    </div>
  );
}
