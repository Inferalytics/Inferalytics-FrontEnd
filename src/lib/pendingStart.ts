/**
 * Hand-off from the start screen to a freshly created workspace:
 * the first question (kept in sessionStorage so a reload does not lose it)
 * and an optional attached file (kept in memory — files cannot be serialised).
 */
const KEY = 'inferalytics-start';
let pendingFile: { batchId: string; file: File } | null = null;

export function setPendingStart(batchId: string, question: string, file?: File | null) {
  try { sessionStorage.setItem(KEY, JSON.stringify({ batchId, question })); } catch { /* private mode */ }
  pendingFile = file ? { batchId, file } : null;
}

export function takePendingStart(batchId: string): { question: string; file: File | null } | null {
  let question = '';
  try {
    const raw = sessionStorage.getItem(KEY);
    if (raw) {
      const v = JSON.parse(raw) as { batchId: string; question: string };
      if (v.batchId === batchId) { question = v.question || ''; sessionStorage.removeItem(KEY); }
    }
  } catch { /* ignore */ }
  const file = pendingFile && pendingFile.batchId === batchId ? pendingFile.file : null;
  if (file) pendingFile = null;
  if (!question && !file) return null;
  return { question, file };
}
