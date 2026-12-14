import type { ParsedCsv } from '../csv/parse.js';

export type Issue = { code: string; severity: 'error' | 'warning'; row?: number; column?: number; message: string };
export type Report = { issues: Issue[]; rowCount: number; columnCount: number; issueCount: number; countsByCode: Record<string, number>; truncated: boolean };
const ISSUE_LIMIT = 1000;
const starter = /^[=+@＝＋－＠-]/u;

/** Conservative warning, not a guarantee about spreadsheet behavior. */
export function isFormulaRisk(cell: string): boolean {
  return /^[\t\r\n]/u.test(cell) || starter.test(cell.trimStart());
}

export function analyze(parsed: ParsedCsv): Report {
  const report: Report = { issues: [], rowCount: Math.max(0, parsed.rows.length - 1), columnCount: parsed.rows[0]?.length ?? 0, issueCount: 0, countsByCode: {}, truncated: false };
  function add(issue: Issue): void {
    report.issueCount++;
    report.countsByCode[issue.code] = (report.countsByCode[issue.code] ?? 0) + 1;
    if (report.issues.length < ISSUE_LIMIT) report.issues.push(issue);
    else report.truncated = true;
  }
  if (!parsed.rows.length) add({ code: 'empty_file', severity: 'error', message: 'No CSV records.' });
  const headers = new Set<string>();
  const rows = new Set<string>();
  for (const [index, record] of parsed.rows.entries()) {
    const row = index + 1;
    if (index === 0 && record.length === 0) add({ code: 'empty_header', severity: 'error', row, message: 'Header has no columns.' });
    if (index > 0) {
      if (record.length !== report.columnCount) add({ code: 'ragged_row', severity: 'error', row, message: 'Field count differs from header.' });
      if (record.every(cell => cell.trim() === '')) add({ code: 'blank_row', severity: 'warning', row, message: 'Data record is blank.' });
      else {
        const key = JSON.stringify(record);
        if (rows.has(key)) add({ code: 'duplicate_row', severity: 'warning', row, message: 'Data record exactly repeats an earlier record.' });
        rows.add(key);
      }
    }
    for (const [i, cell] of record.entries()) {
      const column = i + 1;
      const trimmed = cell.trim();
      if (index === 0) {
        const key = trimmed.toLowerCase();
        if (!key) add({ code: 'empty_header', severity: 'error', row, column, message: 'Column header is empty.' });
        else if (headers.has(key)) add({ code: 'duplicate_header', severity: 'warning', row, column, message: 'Column header repeats an earlier header after trimming and lowercasing.' });
        else headers.add(key);
      }
      if (trimmed !== cell) add({ code: 'cell_whitespace', severity: 'warning', row, column, message: 'Field has leading or trailing whitespace.' });
      if (isFormulaRisk(cell)) add({ code: 'formula_risk', severity: 'warning', row, column, message: 'Field may be interpreted as a spreadsheet formula.' });
    }
  }
  return report;
}
