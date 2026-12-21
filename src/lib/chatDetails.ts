/**
 * Splits an answer into what is said and the working behind it: tables, code, and lines of
 * calculation ("Revenue = 120 × 4.5 = 540"). The working goes behind a "Details" toggle so
 * the conversation reads as short messages.
 */
const CALC = /[=≈]\s*[-+(]?[$€£]?\d|\d\s*[×x*÷/+−-]\s*[$€£]?\d[\d,.]*\s*[=≈]/;

function isWorking(block: string): boolean {
  const lines = block.split('\n').map(l => l.trim()).filter(Boolean);
  if (lines.length === 0) return false;
  if (lines[0].startsWith('```')) return true;
  if (lines.every(l => l.startsWith('|'))) return true;
  // a run of calculation lines; a sentence with one figure in it stays
  const calc = lines.filter(l => CALC.test(l)).length;
  return calc >= 2 && calc * 2 >= lines.length;
}

/** Blocks separated by blank lines, keeping fenced code together. */
function blocks(text: string): string[] {
  const out: string[] = [];
  let cur: string[] = [];
  let fenced = false;
  for (const line of text.split('\n')) {
    if (line.trim().startsWith('```')) fenced = !fenced;
    if (!fenced && line.trim() === '') {
      if (cur.length) out.push(cur.join('\n'));
      cur = [];
    } else cur.push(line);
  }
  if (cur.length) out.push(cur.join('\n'));
  return out;
}

export function splitDetails(text: string): { said: string; details: string } {
  const parts = blocks(text);
  const said = parts.filter(b => !isWorking(b));
  const details = parts.filter(isWorking);
  // nothing but working: show it, there is nothing shorter to say
  if (said.length === 0 || details.length === 0) return { said: text, details: '' };
  return { said: said.join('\n\n'), details: details.join('\n\n') };
}
