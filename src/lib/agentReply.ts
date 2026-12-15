/** The advisor sometimes writes its own working steps ("THINK — …") before the answer; those are not for the user. */
const STEP = /^[\s*#━─]*(?:PHASE\s*\d\s*[—–:-]\s*)?(?:THINK|CLARIFY|PLAN|EXECUTE)\b[ \t*]*(?:[—–:(→>-]|\n|$)/;

/** What to show while the reply is still being written: nothing as long as it is only working steps. */
/** Bold text that is still being written: close it, so its ** marks are not shown. */
const closeBold = (text: string) => {
  const line = text.slice(text.lastIndexOf('\n') + 1);
  if ((line.match(/\*\*/g) ?? []).length % 2 === 0) return text.replace(/(^|\s)\*$/, '$1').trimEnd();
  return /\*\*\s*$/.test(text) ? text.replace(/\*\*\s*$/, '').trimEnd() : `${text.trimEnd().replace(/([^*])\*$/, '$1')}**`;
};

export function streamingText(text: string): string {
  const head = text.trimStart();
  if (head.length < 8 && ['THINK', 'CLARIFY', 'PLAN', 'EXECUTE', 'PHASE'].some(w => w.startsWith(head.toUpperCase()) && head === head.toUpperCase())) return '';
  return closeBold(cleanAgentReply(text));
}

export function cleanAgentReply(raw: string): string {
  if (!raw) return '';
  const blocks = raw.replace(/━━━\s*PHASE\s*\d.*?━━━/gis, '').split(/\n\s*\n/);
  // drop a step and the lists that belong to it, up to the first ordinary paragraph
  let inStep = false;
  const kept = blocks.filter(b => {
    if (STEP.test(b)) { inStep = true; return false; }
    if (inStep && /^\s*(?:[-•*]\s|\d+[.)]\s|\*\*\s*$)/.test(b)) return false;
    inStep = false;
    return true;
  });
  return kept.join('\n\n')
    .replace(/──\s*DATA\s*(SCIENTIST|ENGINEER)\s*LENS\s*──.*?(?=\n\n|\n[A-Z]|$)/gis, '')
    .replace(/DATA\s*(SCIENTIST|ENGINEER)\s*LENS:.*?(?=\n\n|\n[A-Z]|$)/gis, '')
    .replace(/\*Executed:\*.*$/gm, '')
    .replace(/Vectorising \d+\s*\/\s*\d+ fields/gi, '')
    .replace(/Running pipeline step \d+/gi, '')
    .trim();
}
