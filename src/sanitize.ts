import { isFormulaRisk } from './checks/index.js';

export type SanitizeOptions = { escapeFormulas: boolean; trimWhitespace: boolean; dropBlankRows: boolean };
export type SanitizeCounts = { blankRowsDropped: number; cellsTrimmed: number; formulaCellsEscaped: number };

/** Opt-in value changes; the apostrophe mitigation is not universally safe in spreadsheets. */
export function sanitize(rows: readonly (readonly string[])[], options: SanitizeOptions): { rows: string[][]; counts: SanitizeCounts } {
  const counts: SanitizeCounts = { blankRowsDropped: 0, cellsTrimmed: 0, formulaCellsEscaped: 0 };
  const result: string[][] = [];
  for (const [index, row] of rows.entries()) {
    if (index > 0 && options.dropBlankRows && row.every(cell => cell.trim() === '')) {
      counts.blankRowsDropped++;
      continue;
    }
    result.push(row.map(cell => {
      const output = options.trimWhitespace ? cell.trim() : cell;
      if (output !== cell) counts.cellsTrimmed++;
      if (options.escapeFormulas && isFormulaRisk(output)) {
        counts.formulaCellsEscaped++;
        return "'" + output;
      }
      return output;
    }));
  }
  return { rows: result, counts };
}
