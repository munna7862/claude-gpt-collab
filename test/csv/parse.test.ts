import { describe, expect, it } from 'vitest';
import { CsvParseError, assertDelimiter, parseCsv } from '../../src/csv/parse.js';

describe('parseCsv: structure', () => {
  it('parses a simple file with a final newline', () => {
    const parsed = parseCsv('name,age\nAsha,31\nRavi,27\n');
    expect(parsed.rows).toEqual([
      ['name', 'age'],
      ['Asha', '31'],
      ['Ravi', '27'],
    ]);
    expect(parsed.rowLines).toEqual([1, 2, 3]);
    expect(parsed.lineEnding).toBe('LF');
    expect(parsed.hadBom).toBe(false);
    expect(parsed.delimiter).toBe(',');
  });

  it('does not require a final newline', () => {
    expect(parseCsv('a,b\n1,2').rows).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it('returns no records for empty input', () => {
    expect(parseCsv('')).toEqual({ rows: [], rowLines: [], lineEnding: 'none', hadBom: false, delimiter: ',' });
  });

  it('reports line ending "none" for a single line', () => {
    expect(parseCsv('a,b').lineEnding).toBe('none');
  });

  it('detects CRLF and mixed line endings', () => {
    expect(parseCsv('a\r\nb\r\n').lineEnding).toBe('CRLF');
    expect(parseCsv('a\r\nb\nc').lineEnding).toBe('mixed');
  });

  it('keeps blank lines as a record with one empty field', () => {
    const parsed = parseCsv('a,b\n\n1,2\n');
    expect(parsed.rows).toEqual([['a', 'b'], [''], ['1', '2']]);
    expect(parsed.rowLines).toEqual([1, 2, 3]);
  });

  it('keeps empty fields, including trailing ones', () => {
    expect(parseCsv(',a,,\n').rows).toEqual([['', 'a', '', '']]);
  });

  it('keeps ragged rows as they are', () => {
    expect(parseCsv('a,b,c\n1\n1,2,3,4\n').rows).toEqual([['a', 'b', 'c'], ['1'], ['1', '2', '3', '4']]);
  });

  it('strips and reports a BOM', () => {
    const parsed = parseCsv('﻿id\n1\n');
    expect(parsed.hadBom).toBe(true);
    expect(parsed.rows).toEqual([['id'], ['1']]);
  });

  it('keeps a BOM-like character that is not at the start', () => {
    expect(parseCsv('a,﻿b').rows).toEqual([['a', '﻿b']]);
  });

  it('keeps surrounding whitespace in fields', () => {
    expect(parseCsv(' a , b ').rows).toEqual([[' a ', ' b ']]);
  });

  it('keeps a lone CR outside quotes as data', () => {
    expect(parseCsv('a\rb,c\n').rows).toEqual([['a\rb', 'c']]);
  });

  it('handles Unicode', () => {
    expect(parseCsv('名前,città\n😀,ñ\n').rows).toEqual([
      ['名前', 'città'],
      ['😀', 'ñ'],
    ]);
  });
});

describe('parseCsv: quoting', () => {
  it('unquotes fields and unescapes doubled quotes', () => {
    expect(parseCsv('"a","b ""quoted""",""\n').rows).toEqual([['a', 'b "quoted"', '']]);
  });

  it('allows delimiters and line breaks inside quotes', () => {
    const parsed = parseCsv('id,note\n1,"x, y\nz"\n2,"p\r\nq"\n3,ok\n');
    expect(parsed.rows).toEqual([
      ['id', 'note'],
      ['1', 'x, y\nz'],
      ['2', 'p\r\nq'],
      ['3', 'ok'],
    ]);
    expect(parsed.rowLines).toEqual([1, 2, 4, 6]);
    expect(parsed.lineEnding).toBe('LF');
  });

  it('ignores line breaks inside quotes when detecting line endings', () => {
    expect(parseCsv('"a\r\nb"\nc\n').lineEnding).toBe('LF');
  });

  it('parses a quoted field at end of input', () => {
    expect(parseCsv('a,"b"').rows).toEqual([['a', 'b']]);
  });

  it('parses a quoted blank record', () => {
    expect(parseCsv('a\n""\n').rows).toEqual([['a'], ['']]);
  });
});

describe('parseCsv: delimiters', () => {
  it('parses semicolon files', () => {
    expect(parseCsv('a;b\n"1;2";3\n', { delimiter: ';' }).rows).toEqual([
      ['a', 'b'],
      ['1;2', '3'],
    ]);
  });

  it('parses tab files and leaves commas alone', () => {
    const parsed = parseCsv('a\tb\n1,5\t2\n', { delimiter: '\t' });
    expect(parsed.rows).toEqual([
      ['a', 'b'],
      ['1,5', '2'],
    ]);
    expect(parsed.delimiter).toBe('\t');
  });

  it.each(['|', '', ',,', ' ', 'comma', 1, null])('rejects unsupported delimiter %j', (delimiter) => {
    expect(() => parseCsv('a', { delimiter: delimiter as ',' })).toThrow(TypeError);
  });

  it('uses comma only when the delimiter option is absent', () => {
    expect(parseCsv('a,b').rows).toEqual([['a', 'b']]);
    expect(parseCsv('a,b', {}).rows).toEqual([['a', 'b']]);
    expect(parseCsv('a,b', { delimiter: undefined as unknown as ',' }).rows).toEqual([['a', 'b']]);
  });

  it('assertDelimiter accepts the three supported delimiters', () => {
    for (const d of [',', ';', '\t']) {
      expect(() => assertDelimiter(d)).not.toThrow();
    }
  });

  it('rejects non-string input', () => {
    expect(() => parseCsv(null as unknown as string)).toThrow(TypeError);
  });
});

describe('parseCsv: malformed input', () => {
  const failsAt = (text: string, line: number, column: number, message: RegExp): void => {
    try {
      parseCsv(text);
      expect.unreachable(`expected ${JSON.stringify(text)} to fail`);
    } catch (error) {
      expect(error).toBeInstanceOf(CsvParseError);
      const e = error as CsvParseError;
      expect(e.name).toBe('CsvParseError');
      expect(e.message).toMatch(message);
      expect([e.line, e.column]).toEqual([line, column]);
    }
  };

  it('rejects an unterminated quote, pointing at the opening quote', () => {
    failsAt('a,b\n1,"open\nmore\n', 2, 3, /Unterminated quoted field/);
  });

  it('rejects a quote inside an unquoted field', () => {
    failsAt('a,b\n1,x"y\n', 2, 4, /Unexpected quote inside an unquoted field/);
  });

  it('rejects text after a closing quote', () => {
    failsAt('"a"b,c', 1, 4, /Unexpected character after a closing quote/);
  });

  it('rejects whitespace after a closing quote', () => {
    failsAt('a\n"x" ,y\n', 2, 4, /Unexpected character after a closing quote/);
  });

  it('counts lines inside quoted fields for later errors', () => {
    failsAt('"a\nb",c\nd"e\n', 3, 2, /Unexpected quote/);
  });

  it('counts columns past an escaped quote', () => {
    failsAt('"a""b"x', 1, 7, /Unexpected character after a closing quote/);
  });
});
