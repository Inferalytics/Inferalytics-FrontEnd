import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { pickFile, useGo } from '../../../lib/links';

/** Shown on results built from a dataset design that still holds estimated values. */
export default function EstimatesBanner({ share }: { share: number }) {
  const go = useGo();
  const pct = Math.round(share * 100);
  return (
    <div
      role="note"
      className="flex items-center gap-2 px-3 py-2 rounded-lg border border-[#F3D19C] bg-[#FFF8EB] text-[12.5px] text-[#8A5A1C] flex-wrap"
    >
      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
      <span>
        Based on <strong>{pct}% estimated values</strong>. Add your own data to firm this up.
      </span>
      <span className="ml-auto flex gap-3">
        <button className="font-semibold underline underline-offset-2 cursor-pointer" onClick={() => go('table')} data-testid="estimates-table">See which</button>
        <button className="font-semibold underline underline-offset-2 cursor-pointer" onClick={pickFile}>Add a file</button>
      </span>
    </div>
  );
}
