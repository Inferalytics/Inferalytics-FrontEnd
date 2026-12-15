import { useEffect, useState } from 'react';
import { AlertCircle, Check, Clock3, RotateCcw } from 'lucide-react';
import { elapsedLabel } from '../../lib/turnFailure';
import { useTurn } from '../../lib/turn';
import type { Message } from '../../types';

/** Seconds since the work began; nothing for the first moments, so quick answers stay calm. */
function Waited({ since }: { since: number }) {
  const [now, setNow] = useState(since);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const ms = now - since;
  return ms < 3000 ? null : <span className="text-faint tabular-nums text-[12px]" aria-hidden="true" data-testid="turn-time">{elapsedLabel(ms)}</span>;
}

/** What the advisor is doing right now, on one line. */
export function TurnLine({ className = '' }: { className?: string }) {
  const turn = useTurn(s => s.turn);
  const now = turn?.activity ?? (turn && turn.messageId && !turn.delivered ? 'Sending…' : turn?.text ? 'Writing…' : turn?.steps.length ? 'Putting the answer together…' : 'Thinking…');
  return (
    <span className={`flex items-center gap-2 text-[13.5px] text-ink-muted min-w-0 ${className}`} data-testid="turn-now">
      <span className="v-spin shrink-0" />
      <span key={now} className="v-fade-in truncate">{now}</span>
      {turn && <Waited since={turn.startedAt} />}
    </span>
  );
}

/** In the conversation: the finished steps, then the current one. `brief` leaves the steps out, under a text. */
export function TurnStatus({ brief = false }: { brief?: boolean }) {
  const steps = useTurn(s => s.turn?.steps) ?? [];
  // until then the message itself says “Sending…”
  const sending = useTurn(s => !!s.turn?.messageId && !s.turn.delivered && !s.turn.activity);
  if (sending) return null;
  if (brief) return <div className="pl-[36px] -mt-2" data-testid="thinking" role="status"><TurnLine /></div>;
  return (
    <div className="v-msg-a" data-testid="thinking" role="status">
      <span className="av"><img src="/brand/inferalytics-icon.svg" alt="" /></span>
      <div className="mb pt-1 flex flex-col gap-1.5">
        {steps.slice(-5).map((s, i) => (
          <span key={`${s}${i}`} className="v-fade-in flex items-center gap-2 text-[12.5px] text-faint"><Check className="w-[14px] h-[14px] text-ok shrink-0" />{s}</span>
        ))}
        <TurnLine />
      </div>
    </div>
  );
}

/** Under the user's own message: whether it was sent, and what to do if no answer came. */
export function MessageStatus({ msg, onRetry, disabled }: { msg: Message; onRetry: () => void; disabled: boolean }) {
  const delivered = useTurn(s => s.turn?.messageId === msg.id && s.turn?.delivered);
  if (!msg.status) return null;
  if (msg.status === 'pending') {
    return (
      <span className="self-end -mt-2.5 flex items-center gap-1 text-[11.5px] text-faint" data-testid="msg-status">
        {delivered ? <><Check className="w-3 h-3 text-ok" />Sent</> : <><Clock3 className="w-3 h-3" />Sending…</>}
      </span>
    );
  }
  return (
    <div className="v-fade-in self-end -mt-1.5 max-w-[85%] flex items-start gap-2 rounded-lg border border-[#F3C9CE] bg-[#FFF6F7] px-2.5 py-2 text-[12.5px] text-ink" role="alert" data-testid="msg-status">
      <AlertCircle className="w-4 h-4 text-err shrink-0 mt-0.5" />
      <span className="flex flex-col items-start gap-1.5">
        {msg.statusNote}
        <button className="v-btn sec sm" onClick={onRetry} disabled={disabled} data-testid="msg-retry"><RotateCcw />{msg.status === 'interrupted' ? 'Ask again' : 'Try again'}</button>
      </span>
    </div>
  );
}
