import type { DatasetDesign, DesignDimension, DesignFormula } from '../types/api.ts';

/** Something in the table that calculates fine but is probably not what was meant. */
export interface Check {
  /** stays the same while the problem does, so "Ignore" can remember it */
  id: string;
  dim: string;
  period?: string;
  text: string;
}

/** Figures about one item (price, cost per unit); they cannot be added to totals. */
export const isPerUnit = (d: DesignDimension) => /\bper\b|\bprice\b|\baverage\b|\bavg\b|\beach\b|^unit\b|\//i.test(d.name) || d.unit.includes('/');
const isPercent = (d: DesignDimension) => d.unit.trim() === '%';

/** A figure this many times its neighbours is more likely a typing slip than a trend. */
const JUMP = 5;

export function checkTable(design: DatasetDesign): Check[] {
  const byId = new Map(design.dimensions.map(d => [d.id, d]));
  const out: Check[] = [];
  for (const dim of design.dimensions) {
    if (dim.formula) checkFormula(dim, dim.formula, byId, out);
    else checkJumps(design, dim, out);
  }
  return out;
}

function checkFormula(dim: DesignDimension, f: DesignFormula, byId: Map<string, DesignDimension>, out: Check[]) {
  const rows = f.of.map(id => byId.get(id)).filter((d): d is DesignDimension => !!d);
  if (rows.length !== f.of.length) return;
  if (f.op === 'sum' || f.op === 'difference') {
    const per = rows.find(isPerUnit), total = rows.find(d => !isPerUnit(d));
    const units = [...new Set(rows.map(d => d.unit.trim()).filter(Boolean))];
    if (per && total) {
      const quantity = quantityOf(total, byId);
      out.push({
        id: `${dim.id}:per:${per.id}`, dim: dim.id,
        text: `${per.name} is for one item, but ${total.name} is a total.${quantity ? ` Multiply it by ${quantity.name} first.` : ' Multiply it by the quantity first.'}`,
      });
    } else if (new Set(units.map(u => u.toLowerCase())).size > 1) {
      out.push({ id: `${dim.id}:units:${units.join()}`, dim: dim.id, text: `This adds or subtracts different units: ${units.join(' and ')}.` });
    }
  }
  const percent = rows.find(isPercent);
  if (percent && f.op === 'product' && f.scale === 1 && !isPercent(dim) && rows.some(d => !isPercent(d))) {
    out.push({
      id: `${dim.id}:percent:${percent.id}`, dim: dim.id,
      text: `${percent.name} is in %, so the result is 100 times too large.`,
    });
  }
}

/** The quantity a total was made with: Units Sold, when Revenue = Price × Units Sold. */
function quantityOf(total: DesignDimension, byId: Map<string, DesignDimension>): DesignDimension | undefined {
  const f = total.formula;
  if (f?.op !== 'product' || f.scale !== 1 || f.of.length !== 2) return undefined;
  const parts = f.of.map(id => byId.get(id));
  const quantity = parts.filter(d => d && !isPerUnit(d) && !isPercent(d));
  return quantity.length === 1 ? quantity[0] : undefined;
}

function checkJumps(design: DatasetDesign, dim: DesignDimension, out: Check[]) {
  const row = design.periods.map(p => ({ p, v: design.cells[dim.id]?.[p.key]?.value })).filter((x): x is { p: typeof x.p; v: number } => x.v !== undefined && x.v > 0);
  if (row.length < 4) return;
  row.forEach(({ p, v }, i) => {
    const next = [row[i - 1]?.v, row[i + 1]?.v].filter((n): n is number => n !== undefined);
    // at the edge a second neighbour decides which of the two figures is the odd one
    if (next.length === 1) next.push(row[i === 0 ? 2 : i - 2].v);
    const times = Math.min(...next.map(n => v / n)), under = Math.min(...next.map(n => n / v));
    const by = Math.max(times, under);
    if (by < JUMP) return;
    const factor = by.toLocaleString('en-US', { maximumFractionDigits: 0 });
    out.push({ id: `${dim.id}:jump:${p.key}:${v}`, dim: dim.id, period: p.key, text: times > under ? `${p.label} is about ${factor} times the years around it. Is there a zero too many?`.replace('years', unitOfTime(design)) : `${p.label} is about ${factor} times smaller than the years around it. Is a zero missing?`.replace('years', unitOfTime(design)) });
  });
}
const unitOfTime = (design: DatasetDesign) => (design.granularity === 'yearly' ? 'years' : 'quarters');
