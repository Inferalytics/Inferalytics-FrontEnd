import { useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { tell } from '../../lib/links';
import { useTurn } from '../../lib/turn';
import { useUi } from '../../store/useUi';
import { Menu } from './Menu';

/** Sends on click, and knows whether the answer being worked on is the one it asked for. */
function useSend() {
  const turn = useTurn(s => s.turn);
  const busy = useUi(s => s.busy);
  const [mine, setMine] = useState<string | null>(null);
  const send = (message: string) => {
    tell(message);
    setMine(useTurn.getState().turn?.messageId ?? null);
  };
  return { send, busy: busy || !!turn, working: !!mine && turn?.messageId === mine };
}

interface Props { icon?: ReactNode; children: ReactNode; className?: string; title?: string; testId?: string }

/** A button that sends its message to the advisor. It spins until the answer is there. */
export function AskButton({ message, icon, children, className = 'v-btn sec sm', title, testId }: Props & { message: string }) {
  const { send, busy, working } = useSend();
  return (
    <button className={className} onClick={() => send(message)} disabled={busy} aria-busy={working} title={title} data-testid={testId}>
      {working ? <span className="v-spin" /> : icon}{children}
    </button>
  );
}

/** The same for a question with a choice in it: the choice sends it. */
export function AskMenu({ heading, options, icon, children, className = 'v-btn sec sm', title, testId }: Props & { heading: string; options: { label: string; note?: string; message: string }[] }) {
  const { send, busy, working } = useSend();
  return (
    <Menu
      align="right"
      width={230}
      trigger={({ toggle, open }) => (
        <button className={className} onClick={toggle} disabled={busy} aria-busy={working} aria-haspopup="menu" aria-expanded={open} title={title} data-testid={testId}>
          {working ? <span className="v-spin" /> : icon}{children}<ChevronDown />
        </button>
      )}
    >
      {close => (
        <div>
          <div className="v-mh">{heading}</div>
          {options.map(o => (
            <button key={o.label} className="v-mi" onClick={() => { close(); send(o.message); }}>
              <span className="min-w-0"><span className="block font-medium">{o.label}</span>{o.note && <span className="ms">{o.note}</span>}</span>
            </button>
          ))}
        </div>
      )}
    </Menu>
  );
}
