import type { DesignTemplate } from '../types/api.ts';

/**
 * Hand-off from the start screen to a freshly created workspace:
 * the first question (kept in sessionStorage so a reload does not lose it)
 * the starting structure picked, and an optional attached file (kept in memory — files cannot be serialised).
 */
const KEY = 'inferalytics-start';
let pendingFile: { batchId: string; file: File } | null = null;

export function setPendingStart(batchId: string, question: string, file?: File | null, template?: DesignTemplate | null) {
  try { sessionStorage.setItem(KEY, JSON.stringify({ batchId, question, template: template ?? null })); } catch { /* private mode */ }
  pendingFile = file ? { batchId, file } : null;
}

export function takePendingStart(batchId: string): { question: string; file: File | null; template: DesignTemplate | null } | null {
  let question = '';
  let template: DesignTemplate | null = null;
  try {
    const raw = sessionStorage.getItem(KEY);
    if (raw) {
      const v = JSON.parse(raw) as { batchId: string; question: string; template?: DesignTemplate | null };
      if (v.batchId === batchId) { question = v.question || ''; template = v.template ?? null; sessionStorage.removeItem(KEY); }
    }
  } catch { /* ignore */ }
  const file = pendingFile && pendingFile.batchId === batchId ? pendingFile.file : null;
  if (file) pendingFile = null;
  if (!question && !file && !template) return null;
  return { question, file, template };
}
