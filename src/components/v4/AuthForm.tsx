import type { ReactNode } from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';

/** Submit button for the sign-in pages: presses in, then says what it is doing while it waits. */
export function AuthSubmit({ loading, disabled, children, busyLabel }: { loading: boolean; disabled?: boolean; children: ReactNode; busyLabel: string }) {
  return (
    <button
      type="submit"
      disabled={loading || disabled}
      aria-busy={loading}
      data-testid="auth-submit"
      className="w-full py-2.5 mt-2 rounded-xl bg-[#0E6BD8] hover:opacity-90 active:scale-[.98] text-white text-[13px] font-bold shadow-xs transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 disabled:cursor-default"
    >
      {loading && <RefreshCw className="h-4 w-4 animate-spin" />}
      <span key={loading ? 'busy' : 'idle'} className="v-fade-in">{loading ? busyLabel : children}</span>
    </button>
  );
}

/** Error box that shakes in each time a new attempt fails. */
export function AuthError({ message }: { message: string }) {
  if (!message) return null;
  return (
    <div key={message} role="alert" data-testid="auth-error" className="v-shake p-3.5 bg-red-50 border border-red-200 rounded-xl flex items-start gap-2.5 text-[12px] text-red-600">
      <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
      <span>{message}</span>
    </div>
  );
}
