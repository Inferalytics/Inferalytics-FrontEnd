import { failureText } from './fileRows.ts';

/** Why an answer did not arrive, in words the user can act on. */
export function turnFailure(err: unknown, delivered: boolean, online: boolean): string {
  const status = (err as { response?: { status?: number } } | null)?.response?.status;
  // a stream that ends early answers 200 and then stops
  const cut = !status || (status === 200 && /ended without/i.test((err as Error).message ?? ''));
  if (cut && delivered) return 'The connection was lost before the answer arrived. The work may still finish, so check your table before you ask again.';
  if (cut) return online ? 'The server could not be reached, so this was not sent.' : 'You are offline, so this was not sent.';
  if (status === 401 || status === 403) return 'Your sign-in has expired. Sign in again to continue.';
  if (status === 429) return 'Too many requests at once. Wait a moment and try again.';
  if (status >= 500) return 'The server had a problem and did not answer.';
  return failureText(err).replace(/ ?Please check the file and try again\.$/, '') || 'The server did not accept this message.';
}

export const elapsedLabel = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
};
