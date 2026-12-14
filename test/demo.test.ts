// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { checkText, cleanText, mount } from '../demo/app.js';

const html = readFileSync(resolve(process.cwd(), 'demo/index.html'), 'utf8');
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
let blobs: Blob[] = [];
let revoked: string[] = [];

function load(): void {
  document.documentElement.innerHTML = html.replace(/^<!doctype html>\s*<html[^>]*>/i, '').replace(/<\/html>\s*$/i, '');
  blobs = [];
  revoked = [];
  mount(
    document,
    (blob) => {
      blobs.push(blob);
      return `blob:test/${blobs.length}`;
    },
    (url) => revoked.push(url),
  );
}
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
function paste(text: string): void {
  $<HTMLTextAreaElement>('text').value = text;
}
async function press(id: 'check' | 'clean'): Promise<void> {
  if (id === 'check') $<HTMLFormElement>('check-form').dispatchEvent(new Event('submit', { cancelable: true }));
  else $<HTMLButtonElement>('clean').click();
  await flush();
  await flush();
}

describe('demo page markup', () => {
  beforeEach(load);

  it('labels every control and announces results politely', () => {
    for (const control of Array.from(document.querySelectorAll('input, select, textarea'))) {
      const id = control.getAttribute('id');
      const labelled = (id && document.querySelector(`label[for="${id}"]`)) || control.closest('label');
      expect(labelled, `control #${id}`).toBeTruthy();
    }
    expect($('status').getAttribute('role')).toBe('status');
    expect($('status').getAttribute('aria-live')).toBe('polite');
    expect(document.querySelectorAll('#issues th[scope="col"]')).toHaveLength(5);
  });

  it('starts with every cleaning option unchecked', () => {
    for (const id of ['escape-formulas', 'trim', 'drop-blank-rows']) {
      expect($<HTMLInputElement>(id).checked).toBe(false);
    }
  });

  it('loads no remote resources and blocks network requests', () => {
    expect(html).not.toMatch(/(src|href)="https?:/);
    expect(html).toContain("connect-src 'none'");
  });
});

describe('demo behavior', () => {
  beforeEach(load);

  it('asks for input when nothing is given', async () => {
    await press('check');
    expect($('status').textContent).toBe('Choose a file or paste some CSV text first.');
    expect($('status').className).toBe('error');
  });

  it('reports a clean file', async () => {
    paste('id,name\n1,Asha\n');
    await press('check');
    expect($('status').textContent).toBe('1 data row, 2 columns. No issues found.');
    expect($<HTMLTableElement>('issues').hidden).toBe(true);
  });

  it('lists issues with source lines and never renders cell text as HTML', async () => {
    paste('id,note\n1,"a\nb"\n2,=<img src=x onerror=alert(1)>\n');
    await press('check');
    expect($('status').textContent).toBe('2 data rows, 2 columns. 1 issue found.');
    const cells = Array.from(document.querySelectorAll('#issues tbody td')).map((td) => td.textContent);
    expect(cells).toEqual(['3 (line 4)', '2', 'warning', 'formula_risk', 'Field may be interpreted as a spreadsheet formula.']);
    expect(document.querySelector('#issues img')).toBeNull();
    expect($('issues-caption').textContent).toBe('Issues: 1 issue');
  });

  it('uses the chosen delimiter', async () => {
    paste('a;b\n1;2\n');
    $<HTMLSelectElement>('delimiter').value = ';';
    await press('check');
    expect($('status').textContent).toBe('1 data row, 2 columns. No issues found.');
    $<HTMLSelectElement>('delimiter').value = 'tab';
    paste('a\tb\n1\t2\n');
    await press('check');
    expect($('status').textContent).toBe('1 data row, 2 columns. No issues found.');
  });

  it('shows parse errors with line and column', async () => {
    paste('a\n"open\n');
    await press('check');
    expect($('status').textContent).toBe('Unterminated quoted field (line 2, column 1)');
  });

  it('refuses to clean without a chosen change', async () => {
    paste('a\n=1\n');
    await press('clean');
    expect($('status').textContent).toBe('Choose at least one change for the cleaned copy.');
    expect(blobs).toHaveLength(0);
  });

  it('makes a cleaned copy for download', async () => {
    paste('id,cmd\n1, =calc\n');
    $<HTMLInputElement>('escape-formulas').checked = true;
    $<HTMLInputElement>('trim').checked = true;
    await press('clean');
    expect($('status').textContent).toBe(
      'Cleaned copy ready (blankRowsDropped 0, cellsTrimmed 1, formulaCellsEscaped 1). Issues before: 2. Issues after: 0. Changed cells no longer hold their original values.',
    );
    expect($<HTMLParagraphElement>('download-wrap').hidden).toBe(false);
    expect($<HTMLAnchorElement>('download').getAttribute('href')).toBe('blob:test/1');
    expect(await blobs[0]?.text()).toBe("id,cmd\n1,'=calc\n");
  });

  it('reads a chosen file before pasted text, and rejects invalid UTF-8', async () => {
    paste('ignored\n=1\n');
    const input = $<HTMLInputElement>('file');
    const good = new File(['a,b\n1,2\n'], 'good.csv', { type: 'text/csv' });
    Object.defineProperty(input, 'files', { value: [good], configurable: true });
    await press('check');
    expect($('status').textContent).toBe('1 data row, 2 columns. No issues found.');
    const bad = new File([new Uint8Array([0x61, 0xff])], 'bad.csv');
    Object.defineProperty(input, 'files', { value: [bad], configurable: true });
    await press('check');
    expect($('status').textContent).toBe('bad.csv is not valid UTF-8 text');
  });

  it('rejects files over 10 MiB before reading them', async () => {
    const big = { name: 'big.csv', size: 10 * 1024 * 1024 + 1, arrayBuffer: () => Promise.reject(new Error('read')) };
    Object.defineProperty($('file'), 'files', { value: [big], configurable: true });
    await press('check');
    expect($('status').textContent).toBe('big.csv is 10485761 bytes; the limit is 10485760 bytes (10 MiB)');
  });
});

/** A file whose contents arrive only when the test says so. */
function deferredFile(name: string, text: string) {
  let settle!: { resolve: () => void; reject: (error: Error) => void };
  const bytes = new TextEncoder().encode(text);
  const file = {
    name,
    size: bytes.length,
    arrayBuffer: () =>
      new Promise<ArrayBuffer>((resolve, reject) => {
        settle = { resolve: () => resolve(bytes.buffer as ArrayBuffer), reject };
      }),
  };
  return { file, resolve: () => settle.resolve(), reject: (e: Error) => settle.reject(e) };
}
function choose(file: unknown, notify = true): void {
  const input = $<HTMLInputElement>('file');
  Object.defineProperty(input, 'files', { value: file === undefined ? [] : [file], configurable: true });
  if (notify) input.dispatchEvent(new Event('change'));
}
function setDelimiter(value: string, notify = true): void {
  const select = $<HTMLSelectElement>('delimiter');
  select.value = value;
  if (notify) select.dispatchEvent(new Event('change'));
}

describe('demo with slow file reads', () => {
  beforeEach(load);

  it('lets only the newest action render when an older read finishes last', async () => {
    const a = deferredFile('a.csv', 'id,cmd\n1,=calc\n');
    choose(a.file);
    $<HTMLInputElement>('escape-formulas').checked = true;
    await press('clean');
    expect($('status').textContent).toBe('Working…');

    choose(new File(['x;y\n1;2\n'], 'b.csv'));
    setDelimiter(';');
    await press('check');
    expect($('status').textContent).toBe('1 data row, 2 columns. No issues found.');

    a.resolve();
    await flush();
    await flush();
    expect($('status').textContent).toBe('1 data row, 2 columns. No issues found.');
    expect(blobs).toHaveLength(0);
    expect($<HTMLParagraphElement>('download-wrap').hidden).toBe(true);
  });

  it('ignores a late failure from an older read', async () => {
    const a = deferredFile('a.csv', 'a\n');
    choose(a.file);
    await press('check');
    choose(new File(['a,b\n1,2\n'], 'b.csv'));
    await press('check');
    expect($('status').textContent).toBe('1 data row, 2 columns. No issues found.');
    a.reject(new Error('read failed'));
    await flush();
    await flush();
    expect($('status').textContent).toBe('1 data row, 2 columns. No issues found.');
    expect($('status').className).toBe('');
  });

  it('drops a pending result when the input or options change before it arrives', async () => {
    const a = deferredFile('a.csv', 'a,b\n1,2\n');
    choose(a.file);
    await press('check');
    setDelimiter(';');
    a.resolve();
    await flush();
    await flush();
    expect($('status').textContent).toBe('');
    expect($<HTMLTableElement>('issues').hidden).toBe(true);
  });

  it('uses the delimiter chosen when the action started', async () => {
    const a = deferredFile('a.csv', 'a,b\n1,2\n');
    choose(a.file);
    await press('check');
    setDelimiter(';', false);
    a.resolve();
    await flush();
    await flush();
    expect($('status').textContent).toBe('1 data row, 2 columns. No issues found.');
  });

  it('revokes the previous download when the input changes or a new action starts', async () => {
    paste('a\n=1\n');
    $<HTMLInputElement>('escape-formulas').checked = true;
    await press('clean');
    expect($<HTMLAnchorElement>('download').getAttribute('href')).toBe('blob:test/1');

    $<HTMLTextAreaElement>('text').dispatchEvent(new Event('input'));
    expect(revoked).toEqual(['blob:test/1']);
    expect($<HTMLParagraphElement>('download-wrap').hidden).toBe(true);
    expect($<HTMLAnchorElement>('download').hasAttribute('href')).toBe(false);
    expect($('status').textContent).toBe('');

    await press('clean');
    expect($<HTMLAnchorElement>('download').getAttribute('href')).toBe('blob:test/2');
    $<HTMLInputElement>('trim').dispatchEvent(new Event('change'));
    expect(revoked).toEqual(['blob:test/1', 'blob:test/2']);

    await press('clean');
    await press('check');
    expect(revoked).toEqual(['blob:test/1', 'blob:test/2', 'blob:test/3']);
    expect($<HTMLParagraphElement>('download-wrap').hidden).toBe(true);
  });

  it('rejects oversized pasted text before encoding it', async () => {
    const encode = TextEncoder.prototype.encode;
    let calls = 0;
    TextEncoder.prototype.encode = function (input?: string) {
      calls += 1;
      return encode.call(this, input);
    };
    try {
      paste('a'.repeat(10 * 1024 * 1024 + 1));
      await press('check');
    } finally {
      TextEncoder.prototype.encode = encode;
    }
    expect($('status').textContent).toBe('The pasted text is over the limit of 10485760 bytes (10 MiB)');
    expect(calls).toBe(0);
  });
});

describe('demo helpers', () => {
  it('keeps CRLF and BOM when cleaning, and writes LF otherwise', () => {
    const crlf = cleanText('﻿a\r\n=1\r\n', ',', { escapeFormulas: true, trimWhitespace: false, dropBlankRows: false });
    expect(crlf.text).toBe("﻿a\r\n'=1\r\n");
    expect(crlf.lineEnding).toBe('CRLF');
    const mixed = cleanText('a\r\nb\n', ',', { escapeFormulas: false, trimWhitespace: true, dropBlankRows: false });
    expect(mixed.lineEnding).toBe('LF');
    expect(checkText('x\n', ',').report.rowCount).toBe(0);
  });
});
