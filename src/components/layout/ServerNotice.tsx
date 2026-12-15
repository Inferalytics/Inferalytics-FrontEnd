import { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';
import { useServerStatus } from '../../lib/serverStatus';
import { elapsedLabel } from '../../lib/turnFailure';

/** Says why nothing is happening: no internet, or a server that takes long to answer. */
export default function ServerNotice() {
  const slowSince = useServerStatus(s => s.slowSince);
  const [online, setOnline] = useState(navigator.onLine);
  const [now, setNow] = useState(0);

  useEffect(() => {
    const check = () => setOnline(navigator.onLine);
    window.addEventListener('online', check);
    window.addEventListener('offline', check);
    return () => { window.removeEventListener('online', check); window.removeEventListener('offline', check); };
  }, []);
  useEffect(() => {
    if (!slowSince) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [slowSince]);

  if (online && !slowSince) return null;
  const waited = slowSince ? now - slowSince : 0;
  return (
    <div className="v-notice" role="status" data-testid="server-notice">
      {online ? <span className="v-spin" /> : <WifiOff className="w-4 h-4 shrink-0" />}
      <span>{!online ? 'You are offline. This page continues when the connection is back.' : waited > 60_000 ? 'The server is not answering right now. Still trying' : 'The server is slow to answer. Still loading'}</span>
      {online && waited > 0 && <span className="tabular-nums text-faint" aria-hidden="true">{elapsedLabel(waited)}</span>}
    </div>
  );
}
