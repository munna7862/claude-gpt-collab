import { CsvParseError, parseCsv } from '../csv/parse.js';
import type { ParsedCsv } from '../csv/parse.js';
import { writeCsv } from '../csv/write.js';
import { analyze } from '../checks/index.js';
import type { Issue, Report } from '../checks/index.js';
import { sanitize } from '../sanitize.js';
import type { Delimiter, LineEnding } from '../types.js';
import { VERSION } from '../version.js';
import { USAGE, UsageError, parseCliArgs } from './args.js';
import type { CheckCommand, CleanCommand } from './args.js';
import { InputError, readInputFile, writeNewFile } from './io.js';

export type Output = { stdout: (text: string) => void; stderr: (text: string) => void };

/** Exit codes: 0 no issues, 1 issues found or remaining, 2 usage, input or output error. */
export const EXIT = { OK: 0, ISSUES: 1, ERROR: 2 } as const;

const DELIMITER_NAME: Record<Delimiter, string> = { ',': 'comma', ';': 'semicolon', '\t': 'tab' };

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

function location(issue: Issue, rowLines: readonly number[]): string {
  const parts: string[] = [];
  if (issue.row !== undefined) {
    const line = rowLines[issue.row - 1];
    parts.push(line === undefined ? `row ${issue.row}` : `row ${issue.row} (line ${line})`);
  }
  if (issue.column !== undefined) parts.push(`column ${issue.column}`);
  return parts.length > 0 ? parts.join(', ') : 'file';
}

function issueLines(report: Report, rowLines: readonly number[]): string[] {
  const lines = report.issues.map(
    (issue) => `  ${issue.severity} ${location(issue, rowLines)} [${issue.code}]: ${issue.message}`,
  );
  if (report.truncated) {
    lines.push(`  (showing the first ${report.issues.length} of ${report.issueCount} issues)`);
  }
  return lines;
}

function summaryLine(label: string, report: Report): string {
  const counts = Object.entries(report.countsByCode)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([code, n]) => `${code} ${n}`)
    .join(', ');
  return `${label}: ${plural(report.rowCount, 'data row')}, ${plural(report.columnCount, 'column')}, ${plural(
    report.issueCount,
    'issue',
  )}${counts ? ` (${counts})` : ''}`;
}

/** The report with each listed issue's source line added, so JSON stays bounded by the issue cap. */
function withLines(report: Report, rowLines: readonly number[]): Report & { issues: Array<Issue & { line?: number }> } {
  return {
    ...report,
    issues: report.issues.map((issue) => {
      const line = issue.row === undefined ? undefined : rowLines[issue.row - 1];
      return line === undefined ? issue : { ...issue, line };
    }),
  };
}

function json(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

async function load(file: string, delimiter: Delimiter): Promise<ParsedCsv> {
  const text = await readInputFile(file);
  return parseCsv(text, { delimiter });
}

async function runCheck(cmd: CheckCommand, out: Output): Promise<number> {
  const parsed = await load(cmd.file, cmd.delimiter);
  const report = analyze(parsed);
  if (cmd.format === 'json') {
    out.stdout(
      json({
        file: cmd.file,
        delimiter: DELIMITER_NAME[cmd.delimiter],
        lineEnding: parsed.lineEnding,
        hadBom: parsed.hadBom,
        report: withLines(report, parsed.rowLines),
      }),
    );
  } else {
    out.stdout([summaryLine(cmd.file, report), ...issueLines(report, parsed.rowLines)].join('\n'));
  }
  return report.issueCount > 0 ? EXIT.ISSUES : EXIT.OK;
}

async function runClean(cmd: CleanCommand, out: Output): Promise<number> {
  const parsed = await load(cmd.file, cmd.delimiter);
  const before = analyze(parsed);
  const { rows, counts } = sanitize(parsed.rows, {
    escapeFormulas: cmd.escapeFormulas,
    trimWhitespace: cmd.trimWhitespace,
    dropBlankRows: cmd.dropBlankRows,
  });

  const keepEnding = parsed.lineEnding === 'LF' || parsed.lineEnding === 'CRLF';
  const lineEnding: LineEnding = keepEnding ? (parsed.lineEnding as LineEnding) : 'LF';
  const lineEndingNote =
    parsed.lineEnding === 'mixed'
      ? 'Line endings were mixed in the input; the output uses LF.'
      : parsed.lineEnding === 'none'
        ? 'The input had no line endings; the output uses LF.'
        : undefined;

  const text = writeCsv(rows, { delimiter: cmd.delimiter, lineEnding, bom: parsed.hadBom });
  await writeNewFile(cmd.output, text, cmd.file);
  const written = parseCsv(text, { delimiter: cmd.delimiter });
  const after = analyze(written);

  if (cmd.format === 'json') {
    out.stdout(
      json({
        file: cmd.file,
        output: cmd.output,
        delimiter: DELIMITER_NAME[cmd.delimiter],
        inputLineEnding: parsed.lineEnding,
        lineEnding,
        lineEndingNormalized: !keepEnding,
        bom: parsed.hadBom,
        counts,
        before: withLines(before, parsed.rowLines),
        after: withLines(after, written.rowLines),
      }),
    );
  } else {
    const changes = Object.entries(counts)
      .map(([name, n]) => `${name} ${n}`)
      .join(', ');
    out.stdout(
      [
        `Wrote ${cmd.output} (${DELIMITER_NAME[cmd.delimiter]}-delimited, ${lineEnding} line endings${
          parsed.hadBom ? ', BOM kept' : ''
        })`,
        `Changes: ${changes}`,
        ...(lineEndingNote ? [lineEndingNote] : []),
        summaryLine('Before', before),
        summaryLine('After', after),
        ...issueLines(after, written.rowLines),
        'Transformed cells no longer hold their original values. Formula-risk mitigation reduces, but does not remove, the risk in every spreadsheet app.',
      ].join('\n'),
    );
  }
  return after.issueCount > 0 ? EXIT.ISSUES : EXIT.OK;
}

/** Run the CLI with the given arguments. Never throws; returns the exit code. */
export async function run(argv: readonly string[], out: Output): Promise<number> {
  try {
    const cmd = parseCliArgs(argv);
    switch (cmd.command) {
      case 'help':
        out.stdout(USAGE);
        return EXIT.OK;
      case 'version':
        out.stdout(VERSION);
        return EXIT.OK;
      case 'check':
        return await runCheck(cmd, out);
      case 'clean':
        return await runClean(cmd, out);
    }
  } catch (error) {
    if (error instanceof UsageError) {
      out.stderr(`datasieve: ${error.message}\n\n${USAGE}`);
    } else if (error instanceof CsvParseError || error instanceof InputError) {
      out.stderr(`datasieve: ${error.message}`);
    } else {
      out.stderr(`datasieve: unexpected error: ${(error as Error).message}`);
    }
    return EXIT.ERROR;
  }
}
