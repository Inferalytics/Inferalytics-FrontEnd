/**
 * The column names of a parsed row, label columns first. JavaScript always lists number-like keys
 * ("2021") before the others, so a file with a column per year would lose its first column's place.
 */
export function columnsOf(row: Record<string, unknown> | undefined | null): string[] {
  const keys = Object.keys(row ?? {});
  const isNumber = (k: string) => /^\d+$/.test(k);
  return [...keys.filter(k => !isNumber(k)), ...keys.filter(isNumber)];
}
