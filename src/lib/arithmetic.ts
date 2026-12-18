/** Works out plain arithmetic such as "30*1.1" or "(120-20)/4"; undefined when it is anything else. */
export function arithmetic(text: string): number | undefined {
  const src = text.replace(/[\s,$€£]/g, '');
  if (src.length > 200 || !/^[-+*/().\d]+$/.test(src)) return undefined;
  const tokens = src.match(/\d+\.?\d*|\.\d+|[-+*/()]/g) ?? [];
  if (tokens.join('') !== src) return undefined;
  let pos = 0;
  const sum = (): number => {
    let v = product();
    while (tokens[pos] === '+' || tokens[pos] === '-') v = tokens[pos++] === '+' ? v + product() : v - product();
    return v;
  };
  const product = (): number => {
    let v = single();
    while (tokens[pos] === '*' || tokens[pos] === '/') v = tokens[pos++] === '*' ? v * single() : v / single();
    return v;
  };
  const single = (): number => {
    const t = tokens[pos++];
    if (t === '-') return -single();
    if (t === '(') { const v = sum(); return tokens[pos++] === ')' ? v : NaN; }
    return t !== undefined && /[\d.]/.test(t[0]) ? Number(t) : NaN;
  };
  const v = sum();
  return pos === tokens.length && Number.isFinite(v) ? Number(v.toFixed(6)) : undefined;
}
