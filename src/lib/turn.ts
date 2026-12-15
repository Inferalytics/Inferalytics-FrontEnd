import { create } from 'zustand';

/** The answer being worked on. It belongs to one workspace, also when the user looks at another one. */
export interface Turn {
  batchId: string;
  messageId: string | null;
  startedAt: number;
  /** the server has the message */
  delivered: boolean;
  /** what is finished, in the order it happened */
  steps: string[];
  activity: string | null;
  /** the answer as it is being written */
  text: string;
}

export const useTurn = create<{ turn: Turn | null }>(() => ({ turn: null }));
const change = (fn: (t: Turn) => Turn) => useTurn.setState(s => (s.turn ? { turn: fn(s.turn) } : s));

/** Start working, or go on with the work already running in this workspace (an upload, then its answer). */
export const beginTurn = (batchId: string, messageId: string | null = null) => useTurn.setState(({ turn }) => ({
  turn: turn && (turn.batchId === batchId || !turn.batchId)
    ? { ...turn, batchId, messageId: messageId ?? turn.messageId, delivered: messageId ? false : turn.delivered }
    : { batchId, messageId, startedAt: Date.now(), delivered: false, steps: [], activity: null, text: '' },
}));
export const endTurn = () => useTurn.setState({ turn: null });
export const turnDelivered = () => change(t => ({ ...t, delivered: true }));

/** Show what is happening now; what was shown before is done. */
export const setActivity = (activity: string | null) => change(t => {
  const before = t.activity?.replace(/…$/, '');
  const steps = before && t.activity !== activity && t.steps.at(-1) !== before ? [...t.steps, before] : t.steps;
  return { ...t, activity, steps };
});
export const addTurnText = (text: string) => change(t => ({ ...t, text: t.text + text }));
export const clearTurnText = () => change(t => (t.text ? { ...t, text: '' } : t));
