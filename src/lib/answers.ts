import type { AgentResponse, OptimizationSettings } from '../types/api';

/** An answer that arrived while its workspace was not open. It is applied when the user comes back to it. */
export interface WaitingAnswer { res: AgentResponse; text: string; settings?: OptimizationSettings }

const waiting = new Map<string, WaitingAnswer>();
export const keepAnswer = (batchId: string, a: WaitingAnswer) => { waiting.set(batchId, a); };
export const takeAnswer = (batchId: string): WaitingAnswer | undefined => {
  const a = waiting.get(batchId);
  waiting.delete(batchId);
  return a;
};

/** Answers the app shows as a step of its own (a question about the data, a web lookup), not as text. */
export const answerIsStep = (res: AgentResponse) => {
  const ui = res.ui_command?.action;
  return ui === 'stream_web_data' || ui === 'render_upload_modal' || res.pipeline_step === 'awaiting_file_decision';
};
