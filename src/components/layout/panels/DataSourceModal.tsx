import React from 'react';
import { createPortal } from 'react-dom';
import { Upload, Globe, PencilRuler } from 'lucide-react';

interface DataSourceModalProps {
  onYes: () => void;
  onNo: () => void;
  /** Set when an approved dataset design is waiting for real values: adds "Continue with the estimates". */
  onEstimates?: () => void;
  /** How many values of the design are still estimates */
  estimated?: number;
  /** Set when the question was reopened by the user, so it can be closed without choosing */
  onClose?: () => void;
}

/**
 * Blocking choice: the World Model cannot be built until a data source is picked,
 * so the backdrop does not close it. Rendered into <body> so the chat panel's
 * transform does not trap it inside the panel.
 */
export default function DataSourceModal({ onYes, onNo, onEstimates, estimated = 0, onClose }: DataSourceModalProps) {
  const designMode = Boolean(onEstimates);

  const options = [
    {
      key: 'file', onClick: onYes, Icon: Upload, primary: true,
      title: designMode ? 'Upload my data file' : 'Upload my data file',
      desc: designMode ? 'CSV, Excel or JSON, matched to your rows and periods' : 'CSV, Excel or JSON, combined with the web benchmarks',
    },
    {
      key: 'web', onClick: onNo, Icon: Globe, primary: false,
      title: designMode ? 'Look up values on the web' : 'Use the web benchmarks only',
      desc: designMode ? 'Searches for the latest finished period. Takes a few minutes; you check each value before it is used.' : 'Build from the collected industry data. No upload needed.',
    },
    ...(onEstimates ? [{
      key: 'est', onClick: onEstimates, Icon: PencilRuler, primary: false,
      title: estimated ? 'Continue with the estimates' : 'Continue with these values',
      desc: estimated ? 'Results are labelled as based on estimates' : 'Build the model from the values in your table',
    }] : []),
  ];

  return createPortal(
    <div className="v-scrim" data-testid="data-source-dialog">
      <div className="v-dlg" role="dialog" aria-modal="true" aria-labelledby="ds-title" style={{ width: 480 }}>
        <div className="flex items-start gap-3 px-5 pt-5">
          <div className="w-10 h-10 rounded-lg bg-tint text-btn grid place-items-center shrink-0"><Upload className="h-5 w-5" /></div>
          <div>
            <h2 id="ds-title" className="text-[16px] font-semibold text-ink leading-snug">
              {!designMode ? 'Add your own data file?' : estimated ? 'Where should the real values come from?' : 'Use the values in your table?'}
            </h2>
            <p className="text-[13px] text-ink-muted leading-relaxed mt-1">
              {designMode
                ? estimated
                  ? `The structure is approved and ${estimated} value${estimated === 1 ? ' is' : 's are'} still estimated. Replace them with your own file or with web data, or build the model as it is.`
                  : 'The structure is approved and has no estimates. Build the model from it, or bring in other values first.'
                : 'Web benchmarks are collected. Your own data, if you add it, is combined with them.'}
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-2 px-5 py-4">
          {options.map(({ key, onClick, Icon, primary, title, desc }) => (
            <button
              key={key}
              onClick={onClick}
              data-testid={`ds-${key}`}
              className={`group w-full flex items-center gap-3 p-3 rounded-[10px] border text-left transition-colors ${
                primary ? 'border-[#B9CCEA] bg-tint hover:border-btn' : 'border-line bg-white hover:border-[#B9CCEA] hover:bg-[#FAFBFE]'}`}
            >
              <span className={`w-9 h-9 rounded-lg grid place-items-center shrink-0 ${primary ? 'bg-btn text-white' : 'bg-line2 text-ink-muted group-hover:text-btn'}`}>
                <Icon className="h-[18px] w-[18px]" />
              </span>
              <span className="min-w-0">
                <span className={`block text-[13.5px] font-semibold ${primary ? 'text-btn' : 'text-ink'}`}>{title}</span>
                <span className="block text-[12px] text-ink-muted leading-snug">{desc}</span>
              </span>
            </button>
          ))}
        </div>

        <div className="da !justify-center">
          {onClose
            ? <button className="v-btn ghost sm" onClick={onClose} data-testid="ds-close">Not now</button>
            : <span className="text-[12px] text-faint">Pick one to continue. The model is built after this step.</span>}
        </div>
      </div>
    </div>,
    document.body,
  );
}
