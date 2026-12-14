import { describe, expect, it } from 'vitest';
import { parseCsv } from '../../src/csv/parse.js';
import { writeCsv } from '../../src/csv/write.js';
import type { Delimiter, LineEnding } from '../../src/types.js';

describe('writeCsv', () => {
  it('writes plain fields with a trailing newline', () => {
    expect(writeCsv([['a', 'b'], ['1', '2']], { delimiter: ',', lineEnding: 'LF' })).toBe('a,b\n1,2\n');
  });

  it('supports CRLF, BOM and no trailing newline', () => {
    expect(
      writeCsv([['a'], ['b']], { delimiter: ',', lineEnding: 'CRLF', bom: true, trailingNewline: false }),
    ).toBe('﻿a\r\nb');
  });

  it('writes nothing for no records', () => {
    expect(writeCsv([], { delimiter: ',', lineEnding: 'LF' })).toBe('');
  });

  it('quotes fields that need it and doubles quotes', () => {
    const out = writeCsv([['x,y', 'say "hi"', 'line\nbreak', 'cr\rhere', 'plain']], {
      delimiter: ',',
      lineEnding: 'LF',
    });
    expect(out).toBe('"x,y","say ""hi""","line\nbreak","cr\rhere",plain\n');
  });

  it('only quotes the active delimiter', () => {
    expect(writeCsv([['a,b', 'c;d']], { delimiter: ';', lineEnding: 'LF' })).toBe('a,b;"c;d"\n');
    expect(writeCsv([['a,b', 'c\td']], { delimiter: '\t', lineEnding: 'LF' })).toBe('a,b\t"c\td"\n');
  });

  it('writes a single empty field as "" so the record survives', () => {
    const rows = [['a'], ['']];
    const out = writeCsv(rows, { delimiter: ',', lineEnding: 'LF', trailingNewline: false });
    expect(out).toBe('a\n""');
    expect(parseCsv(out).rows).toEqual(rows);
  });

  it('quotes a first field that starts with U+FEFF so it is not read as a BOM', () => {
    const rows = [['\uFEFFid', '\uFEFFx']];
    const out = writeCsv(rows, { delimiter: ',', lineEnding: 'LF' });
    expect(out).toBe('"\uFEFFid",\uFEFFx\n');
    expect(parseCsv(out).rows).toEqual(rows);
    expect(parseCsv(out).hadBom).toBe(false);
  });

  it('rejects records without fields and non-string fields', () => {
    expect(() => writeCsv([[]], { delimiter: ',', lineEnding: 'LF' })).toThrow(/Record 1 has no fields/);
    expect(() => writeCsv([['a', 1 as unknown as string]], { delimiter: ',', lineEnding: 'LF' })).toThrow(
      /non-string field/,
    );
  });

  it('rejects unsupported delimiters and line endings', () => {
    expect(() => writeCsv([['a']], { delimiter: '|' as ',', lineEnding: 'LF' })).toThrow(TypeError);
    expect(() => writeCsv([['a']], { delimiter: ',', lineEnding: 'CR' as 'LF' })).toThrow(TypeError);
  });
});

describe('round trip', () => {
  // Small deterministic PRNG (mulberry32) so failures are reproducible.
  const rng = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const alphabet = ['a', 'Z', '1', ' ', ',', ';', '\t', '"', '\n', '\r', '\r\n', '=', '-', 'é', '😀', '﻿'];

  const cases: Array<[Delimiter, LineEnding, boolean, boolean]> = [
    [',', 'LF', false, true],
    [';', 'CRLF', true, false],
    ['\t', 'LF', true, true],
    [',', 'CRLF', false, false],
  ];

  it.each(cases)('parse(write(rows)) === rows for delimiter %j, %s, bom=%s, trailing=%s', (delimiter, lineEnding, bom, trailingNewline) => {
    const random = rng(42 + delimiter.charCodeAt(0) + lineEnding.length);
    for (let n = 0; n < 300; n++) {
      const rowCount = 1 + Math.floor(random() * 5);
      const rows: string[][] = [];
      for (let r = 0; r < rowCount; r++) {
        const width = 1 + Math.floor(random() * 4);
        const row: string[] = [];
        for (let c = 0; c < width; c++) {
          let field = '';
          const len = Math.floor(random() * 6);
          for (let k = 0; k < len; k++) {
            field += alphabet[Math.floor(random() * alphabet.length)];
          }
          row.push(field);
        }
        rows.push(row);
      }
      const text = writeCsv(rows, { delimiter, lineEnding, bom, trailingNewline });
      const parsed = parseCsv(text, { delimiter });
      expect(parsed.rows).toEqual(rows);
      expect(parsed.hadBom).toBe(bom);
    }
  });
});
