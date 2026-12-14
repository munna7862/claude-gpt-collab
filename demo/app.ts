import { CsvParseError, parseCsv } from '../src/csv/parse.js';
import type { ParsedCsv } from '../src/csv/parse.js';
import { writeCsv } from '../src/csv/write.js';
import { analyze } from '../src/checks/index.js';
import type { Report } from '../src/checks/index.js';
import { sanitize } from '../src/sanitize.js';
import type { SanitizeOptions } from '../src/sanitize.js';
import { InputError, MAX_INPUT_BYTES, decodeUtf8 } from '../src/input.js';
import type { Delimiter, LineEnding } from '../src/types.js';

export type CheckResult = { parsed: ParsedCsv; report: Report };
export type CleanResult = {
  text: string;
  counts: Record<string, number>;
  before: Report;
  after: CheckResult;
  lineEnding: LineEnding;
};

/** Parse and analyze CSV text. Throws CsvParseError on malformed input. */
export function checkText(text: string, delimiter: Delimiter): CheckResult {
  const parsed = parseCsv(text, { delimiter });
  return { parsed, report: analyze(parsed) };
}

/** Produce a cleaned copy, preserving delimiter, BOM and a uniform line ending (else LF). */
export function cleanText(text: string, delimiter: Delimiter, options: SanitizeOptions): CleanResult {
  const parsed = parseCsv(text, { delimiter });
  const before = analyze(parsed);
  const { rows, counts } = sanitize(parsed.rows, options);
  const lineEnding: LineEnding = parsed.lineEnding === 'CRLF' ? 'CRLF' : 'LF';
  const out = writeCsv(rows, { delimiter, lineEnding, bom: parsed.hadBom });
  return { text: out, counts, before, after: checkText(out, delimiter), lineEnding };
}

function el<T extends HTMLElement>(doc: Document, id: string): T {
  const found = doc.getElementById(id);
  if (!found) throw new Error(`Missing element #${id}`);
  return found as T;
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

type Snapshot = { file: File | undefined; text: string; delimiter: Delimiter };

/**
 * Wire the demo page. All output uses textContent; nothing is sent anywhere.
 *
 * Every Check or Clean takes a snapshot of the input and options before it awaits anything, and
 * only the newest operation may render. Editing any input or option invalidates what is shown:
 * pending results are dropped and the previous download link is revoked.
 */
export function mount(
  doc: Document,
  createObjectUrl: (blob: Blob) => string = (b) => URL.createObjectURL(b),
  revokeObjectUrl: (url: string) => void = (u) => URL.revokeObjectURL(u),
): void {
  const form = el<HTMLFormElement>(doc, 'check-form');
  const fileInput = el<HTMLInputElement>(doc, 'file');
  const textArea = el<HTMLTextAreaElement>(doc, 'text');
  const delimiterSelect = el<HTMLSelectElement>(doc, 'delimiter');
  const status = el<HTMLParagraphElement>(doc, 'status');
  const table = el<HTMLTableElement>(doc, 'issues');
  const caption = el<HTMLTableCaptionElement>(doc, 'issues-caption');
  const downloadWrap = el<HTMLParagraphElement>(doc, 'download-wrap');
  const download = el<HTMLAnchorElement>(doc, 'download');
  const escapeBox = el<HTMLInputElement>(doc, 'escape-formulas');
  const trimBox = el<HTMLInputElement>(doc, 'trim');
  const dropBox = el<HTMLInputElement>(doc, 'drop-blank-rows');
  const tbody = table.tBodies[0] as HTMLTableSectionElement;
  let lastUrl: string | undefined;
  let generation = 0;

  function snapshot(): Snapshot {
    const value = delimiterSelect.value;
    return {
      file: fileInput.files?.[0],
      text: textArea.value,
      delimiter: value === 'tab' ? '\t' : (value as Delimiter),
    };
  }

  function clearDownload(): void {
    downloadWrap.hidden = true;
    download.removeAttribute('href');
    if (lastUrl !== undefined) {
      revokeObjectUrl(lastUrl);
      lastUrl = undefined;
    }
  }

  /** Drop pending work and anything shown for an earlier input. */
  function invalidate(): void {
    generation += 1;
    clearDownload();
    table.hidden = true;
    tbody.replaceChildren();
    status.className = '';
    status.textContent = '';
  }

  async function readInput(snap: Snapshot): Promise<string> {
    const { file, text } = snap;
    if (file) {
      if (file.size > MAX_INPUT_BYTES) {
        throw new InputError(`${file.name} is ${file.size} bytes; the limit is ${MAX_INPUT_BYTES} bytes (10 MiB)`);
      }
      return decodeUtf8(new Uint8Array(await file.arrayBuffer()), file.name);
    }
    if (text === '') {
      throw new InputError('Choose a file or paste some CSV text first.');
    }
    // UTF-8 never uses fewer bytes than UTF-16 code units, so this rejects oversized text before encoding it.
    if (text.length > MAX_INPUT_BYTES) {
      throw new InputError(`The pasted text is over the limit of ${MAX_INPUT_BYTES} bytes (10 MiB)`);
    }
    return decodeUtf8(new TextEncoder().encode(text), 'The pasted text');
  }

  function showIssues(result: CheckResult, label: string): void {
    const { report, parsed } = result;
    tbody.replaceChildren();
    for (const issue of report.issues) {
      const tr = doc.createElement('tr');
      const line = issue.row === undefined ? undefined : parsed.rowLines[issue.row - 1];
      const cells = [
        issue.row === undefined ? '—' : line === undefined ? String(issue.row) : `${issue.row} (line ${line})`,
        issue.column === undefined ? '—' : String(issue.column),
        issue.severity,
        issue.code,
        issue.message,
      ];
      cells.forEach((value, i) => {
        const td = doc.createElement('td');
        td.textContent = value;
        if (i === 2) td.className = issue.severity;
        tr.append(td);
      });
      tbody.append(tr);
    }
    caption.textContent = report.truncated
      ? `${label}: first ${report.issues.length} of ${report.issueCount} issues`
      : `${label}: ${plural(report.issueCount, 'issue')}`;
    table.hidden = report.issues.length === 0;
  }

  function showError(error: unknown): void {
    table.hidden = true;
    clearDownload();
    status.className = 'error';
    status.textContent =
      error instanceof CsvParseError || error instanceof InputError
        ? error.message
        : `Something went wrong: ${(error as Error).message}`;
  }

  /** Start a new operation: earlier ones can no longer render, and the old download goes away. */
  function begin(): number {
    generation += 1;
    clearDownload();
    status.className = '';
    status.textContent = 'Working…';
    return generation;
  }

  async function onCheck(): Promise<void> {
    const snap = snapshot();
    const mine = begin();
    try {
      const text = await readInput(snap);
      if (mine !== generation) return;
      const result = checkText(text, snap.delimiter);
      const { report } = result;
      status.className = '';
      status.textContent = `${plural(report.rowCount, 'data row')}, ${plural(report.columnCount, 'column')}. ${
        report.issueCount === 0 ? 'No issues found.' : `${plural(report.issueCount, 'issue')} found.`
      }`;
      showIssues(result, 'Issues');
    } catch (error) {
      if (mine === generation) showError(error);
    }
  }

  async function onClean(): Promise<void> {
    const snap = snapshot();
    const options: SanitizeOptions = {
      escapeFormulas: escapeBox.checked,
      trimWhitespace: trimBox.checked,
      dropBlankRows: dropBox.checked,
    };
    const mine = begin();
    if (!options.escapeFormulas && !options.trimWhitespace && !options.dropBlankRows) {
      showError(new InputError('Choose at least one change for the cleaned copy.'));
      return;
    }
    try {
      const text = await readInput(snap);
      if (mine !== generation) return;
      const result = cleanText(text, snap.delimiter, options);
      lastUrl = createObjectUrl(new Blob([result.text], { type: 'text/csv;charset=utf-8' }));
      download.href = lastUrl;
      downloadWrap.hidden = false;
      const changes = Object.entries(result.counts)
        .map(([name, n]) => `${name} ${n}`)
        .join(', ');
      status.className = '';
      status.textContent = `Cleaned copy ready (${changes}). Issues before: ${result.before.issueCount}. Issues after: ${result.after.report.issueCount}. Changed cells no longer hold their original values.`;
      showIssues(result.after, 'Issues left in the cleaned copy');
    } catch (error) {
      if (mine === generation) showError(error);
    }
  }

  for (const control of [fileInput, textArea, delimiterSelect, escapeBox, trimBox, dropBox]) {
    control.addEventListener('input', invalidate);
    control.addEventListener('change', invalidate);
  }
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void onCheck();
  });
  el<HTMLButtonElement>(doc, 'clean').addEventListener('click', () => void onClean());
}
