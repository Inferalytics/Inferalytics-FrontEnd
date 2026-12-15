/**
 * The server keeps one "active workspace" per account, and most /optimization endpoints read it.
 * This keeps track of which workspace the server is on, so requests for a workspace wait until
 * the server has switched to it and never return another workspace's data.
 */
const KEY = 'ips_server_batch';

let confirmed: string | null = null;
let pending: { id: string; done: Promise<void> } | null = null;

/** Set by whichever tab switched last, so a second tab is noticed. */
const lastSwitched = () => { try { return localStorage.getItem(KEY); } catch { return null; } };

export const serverIsOn = (id: string) => confirmed === id && lastSwitched() === id;

/** Resolves when no switch is running (it never rejects). */
export const switchSettled = async (): Promise<void> => {
  while (pending) await pending.done.catch(() => {});
};

/** The workspace this tab works in: the last one it asked the server for. */
let wanted: string | null = null;
let switchTo: ((id: string) => Promise<unknown>) | null = null;
export const wantBatch = (id: string) => { wanted = id; };
export const setSwitcher = (fn: (id: string) => Promise<unknown>) => { switchTo = fn; };

/** Before reading the active workspace: take the server back if another tab moved it. */
export const serverReady = async (): Promise<void> => {
  await switchSettled();
  if (wanted && switchTo && !serverIsOn(wanted)) await switchTo(wanted);
};

/** Run a switch request, sharing one that is already going to the same workspace. */
export function trackSwitch<T>(id: string, request: () => Promise<T>): Promise<T> {
  confirmed = null;
  wanted = id;
  const result = request().then(res => {
    confirmed = id;
    try { localStorage.setItem(KEY, id); } catch { /* private mode: only this tab is tracked */ }
    return res;
  });
  const mine = { id, done: result.then(() => {}, () => {}) };
  pending = mine;
  void mine.done.then(() => { if (pending === mine) pending = null; });
  return result;
}

export const pendingSwitchTo = (id: string) => (pending?.id === id ? pending.done : null);
