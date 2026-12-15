import { useEffect, useState } from 'react';
import { Check, AlertCircle } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { useStore } from '../../store/useStore';

/** Short confirmation that an action finished: "Exported 36 rows", "Workspace deleted"… */
export type ToastOpts = { tone?: 'ok' | 'err' | 'info'; action?: { label: string; fn: () => void } };
type Item = ToastOpts & { id: number; text: string; out?: boolean };

const EVENT = 'inferalytics:toast';
let seq = 0;

export function toast(text: string, opts: ToastOpts = {}) {
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { text, ...opts } }));
}

export function Toaster() {
  const [items, setItems] = useState<Item[]>([]);
  const chatOpen = useStore(s => s.leftSidebarOpen);
  const { pathname } = useLocation();

  useEffect(() => {
    const out = (id: number) => {
      setItems(xs => xs.map(x => (x.id === id ? { ...x, out: true } : x)));
      setTimeout(() => setItems(xs => xs.filter(x => x.id !== id)), 200);
    };
    const onToast = (e: Event) => {
      const d = (e as CustomEvent<{ text: string } & ToastOpts>).detail;
      const id = ++seq;
      // one at a time: the previous toast leaves as the new one arrives
      setItems(xs => [...xs.map(x => ({ ...x, out: true })), { id, ...d }]);
      setTimeout(() => setItems(xs => xs.filter(x => x.id === id || !x.out)), 200);
      setTimeout(() => out(id), d.action ? 6000 : d.tone === 'err' ? 4500 : 2600);
    };
    window.addEventListener(EVENT, onToast);
    return () => window.removeEventListener(EVENT, onToast);
  }, []);

  const beside = chatOpen && pathname.startsWith('/dashboard');
  return (
    <div className={`v-toasts ${beside ? 'beside' : ''}`} aria-live="polite">
      {items.map(t => (
        <div key={t.id} role="status" className={`v-toast ${t.tone === 'err' ? 'err' : ''} ${t.out ? 'out' : ''}`} data-testid="toast">
          {t.tone === 'err' ? <AlertCircle /> : t.tone === 'info' ? null : <Check />}
          <span>{t.text}</span>
          {t.action && (
            <button onClick={() => { t.action!.fn(); setItems(xs => xs.map(x => (x.id === t.id ? { ...x, out: true } : x))); }}>
              {t.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
