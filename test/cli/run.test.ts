import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EXIT, run } from '../../src/cli/run.js';
import { VERSION } from '../../src/version.js';

const dir = mkdtempSync(join(tmpdir(), 'datasieve-run-'));
let n = 0;
function file(content: string | Uint8Array): string {
  const path = join(dir, `in-${++n}.csv`);
  writeFileSync(path, content);
  return path;
}
function out(): string {
  return join(dir, `out-${++n}.csv`);
}
async function cli(...argv: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const code = await run(argv, { stdout: (t) => stdout.push(t), stderr: (t) => stderr.push(t) });
  return { code, stdout: stdout.join('\n'), stderr: stderr.join('\n') };
}

describe('help and version', () => {
  it('prints usage and version', async () => {
    expect(await cli('--help')).toMatchObject({ code: EXIT.OK, stdout: expect.stringContaining('datasieve check') });
    expect(await cli('--version')).toMatchObject({ code: EXIT.OK, stdout: VERSION });
  });

  it('exits 2 with usage on bad arguments', async () => {
    const result = await cli('scan');
    expect(result.code).toBe(EXIT.ERROR);
    expect(result.stderr).toMatch(/Unknown command "scan"/);
    expect(result.stderr).toMatch(/Usage:/);
  });
});

describe('check', () => {
  it('exits 0 for a clean file', async () => {
    const result = await cli('check', file('id,name\n1,Asha\n'));
    expect(result.code).toBe(EXIT.OK);
    expect(result.stdout).toMatch(/1 data row, 2 columns, 0 issues$/);
  });

  it('exits 1 and lists issues with source lines, without cell values', async () => {
    const path = file('id,note\n1,"multi\nline"\n2,=SECRET()\n');
    const result = await cli('check', path);
    expect(result.code).toBe(EXIT.ISSUES);
    expect(result.stdout).toContain('2 data rows, 2 columns, 1 issue (formula_risk 1)');
    expect(result.stdout).toContain('warning row 3 (line 4), column 2 [formula_risk]');
    expect(result.stdout).not.toContain('SECRET');
  });

  it('prints JSON with the full report', async () => {
    const result = await cli('check', file('a;a\n1;2\n'), '--delimiter', 'semicolon', '--format', 'json');
    expect(result.code).toBe(EXIT.ISSUES);
    const body = JSON.parse(result.stdout);
    expect(body).toMatchObject({ delimiter: 'semicolon', lineEnding: 'LF', hadBom: false });
    expect(body).not.toHaveProperty('rowLines');
    expect(body.report.countsByCode).toEqual({ duplicate_header: 1 });
    expect(body.report.issues[0]).toMatchObject({ code: 'duplicate_header', row: 1, column: 2, line: 1 });
  });

  it('mentions truncation when more than 1,000 issues exist', async () => {
    const rows = Array.from({ length: 1001 }, (_, i) => `=${i}`).join('\n');
    const result = await cli('check', file(`id\n${rows}\n`));
    expect(result.stdout).toContain('(showing the first 1000 of 1001 issues)');
  });

  it('reports issues that have no row', async () => {
    const result = await cli('check', file(''));
    expect(result.code).toBe(EXIT.ISSUES);
    expect(result.stdout).toContain('error file [empty_file]');
  });

  it('exits 2 for malformed CSV, invalid UTF-8 and missing files', async () => {
    expect(await cli('check', file('a\n"open\n'))).toMatchObject({
      code: EXIT.ERROR,
      stderr: expect.stringContaining('Unterminated quoted field (line 2, column 1)'),
    });
    expect(await cli('check', file(new Uint8Array([0x61, 0xff])))).toMatchObject({
      code: EXIT.ERROR,
      stderr: expect.stringContaining('is not valid UTF-8 text'),
    });
    expect(await cli('check', join(dir, 'missing.csv'))).toMatchObject({
      code: EXIT.ERROR,
      stderr: expect.stringContaining('file not found'),
    });
  });
});

describe('clean', () => {
  it('writes a new file and exits 0 when no issues remain', async () => {
    const input = file('﻿id,cmd\r\n1, =calc \r\n\r\n2,ok\r\n');
    const output = out();
    const result = await cli('clean', input, '-o', output, '--escape-formulas', '--trim', '--drop-blank-rows');
    expect(result.code).toBe(EXIT.OK);
    expect(readFileSync(output, 'utf8')).toBe("﻿id,cmd\r\n1,'=calc\r\n2,ok\r\n");
    expect(result.stdout).toContain('Wrote ');
    expect(result.stdout).toContain('comma-delimited, CRLF line endings, BOM kept');
    expect(result.stdout).toContain('Changes: blankRowsDropped 1, cellsTrimmed 1, formulaCellsEscaped 1');
    expect(result.stdout).toMatch(/After: 2 data rows, 2 columns, 0 issues/);
    expect(result.stdout).toContain('Formula-risk mitigation reduces');
  });

  it('exits 1 when issues remain and lists them', async () => {
    const output = out();
    const result = await cli('clean', file('id,id\n=1,2\n'), '-o', output, '--escape-formulas');
    expect(result.code).toBe(EXIT.ISSUES);
    expect(readFileSync(output, 'utf8')).toBe("id,id\n'=1,2\n");
    expect(result.stdout).toContain('[duplicate_header]');
  });

  it('writes LF and says so when line endings were mixed', async () => {
    const output = out();
    const result = await cli('clean', file('a\r\n b\nc'), '-o', output, '--trim');
    expect(readFileSync(output, 'utf8')).toBe('a\nb\nc\n');
    expect(result.stdout).toContain('Line endings were mixed in the input; the output uses LF.');
  });

  it('writes LF and says so when the input had no line ending', async () => {
    const output = out();
    const result = await cli('clean', file('a,=b'), '-o', output, '--escape-formulas', '-f', 'json');
    expect(readFileSync(output, 'utf8')).toBe("a,'=b\n");
    expect(JSON.parse(result.stdout)).toMatchObject({ inputLineEnding: 'none', lineEnding: 'LF', lineEndingNormalized: true });
    const text = await cli('clean', file('a,=b'), '-o', out(), '--escape-formulas');
    expect(text.stdout).toContain('The input had no line endings; the output uses LF.');
  });

  it('maps JSON issue lines through quoted line breaks', async () => {
    const result = await cli('clean', file('a,b\n"x\ny",=1\n'), '-o', out(), '--trim', '-f', 'json');
    const body = JSON.parse(result.stdout);
    expect(body.after.issues[0]).toMatchObject({ code: 'formula_risk', row: 2, line: 2 });
    expect(body.before.issues[0]).toMatchObject({ row: 2, line: 2 });
  });

  it('keeps tab delimiters and prints JSON', async () => {
    const output = out();
    const result = await cli('clean', file('a\tb\n@x\t2\n'), '-o', output, '--escape-formulas', '-d', 'tab', '-f', 'json');
    const body = JSON.parse(result.stdout);
    expect(body).toMatchObject({
      delimiter: 'tab',
      inputLineEnding: 'LF',
      lineEnding: 'LF',
      lineEndingNormalized: false,
      bom: false,
      counts: { formulaCellsEscaped: 1 },
    });
    expect(body.before.issueCount).toBe(1);
    expect(body.after.issueCount).toBe(0);
    expect(readFileSync(output, 'utf8')).toBe("a\tb\n'@x\t2\n");
  });

  it('never overwrites an existing file or the input', async () => {
    const input = file('a\n=1\n');
    const existing = out();
    writeFileSync(existing, 'keep');
    expect(await cli('clean', input, '-o', existing, '--escape-formulas')).toMatchObject({
      code: EXIT.ERROR,
      stderr: expect.stringContaining('already exists'),
    });
    expect(readFileSync(existing, 'utf8')).toBe('keep');
    expect(await cli('clean', input, '-o', input, '--escape-formulas')).toMatchObject({ code: EXIT.ERROR });
    expect(readFileSync(input, 'utf8')).toBe('a\n=1\n');
  });

  it('writes nothing when the input is malformed', async () => {
    const output = out();
    expect((await cli('clean', file('"x'), '-o', output, '--trim')).code).toBe(EXIT.ERROR);
    expect(existsSync(output)).toBe(false);
  });
});

describe('unexpected errors', () => {
  it('returns 2 instead of throwing', async () => {
    let calls = 0;
    const code = await run(['--version'], {
      stdout: () => {
        calls++;
        throw new Error('stdout closed');
      },
      stderr: () => {},
    });
    expect(code).toBe(EXIT.ERROR);
    expect(calls).toBe(1);
  });
});
