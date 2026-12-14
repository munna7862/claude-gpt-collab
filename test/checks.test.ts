import { describe, expect, it } from 'vitest';
import { analyze } from '../src/checks/index.js';
import { parseCsv } from '../src/csv/parse.js';

describe('analyze', () => {
  it('reports empty input and accepts a valid header-only file', () => {
    expect(analyze(parseCsv('')).countsByCode).toEqual({ empty_file: 1 });
    expect(analyze(parseCsv('id,name'))).toEqual({ issues: [], rowCount: 0, columnCount: 2, issueCount: 0, countsByCode: {}, truncated: false });
    expect(analyze({ ...parseCsv('id'), rows: [[]] }).countsByCode).toEqual({ empty_header: 1 });
  });
  it('reports independent structural checks and fixed safe messages', () => {
    const r = analyze(parseCsv(' ID,id,\nsecret,data\nsecret,data\n\nsecret,data,x,y'));
    expect(r.rowCount).toBe(4);
    expect(r.columnCount).toBe(3);
    expect(r.countsByCode).toEqual({ cell_whitespace: 1, duplicate_header: 1, empty_header: 1, ragged_row: 4, duplicate_row: 1, blank_row: 1 });
    expect(r.issues.find(i => i.code === 'duplicate_header')).toMatchObject({ row: 1, column: 2 });
    expect(r.issues.find(i => i.code === 'duplicate_row')).toMatchObject({ row: 3 });
    expect(JSON.stringify(r)).not.toContain('secret');
  });
  it('flags leading starters, fullwidth and whitespace in actual parsed header and data fields', () => {
    const r = analyze(parseCsv('=header,note\n" @x","\nvalue"\n＋1,"\tvalue"\n－1,＠name\n"\rvalue",plain\n+1,-2\n"prefix,=part",safe'));
    expect(r.countsByCode.formula_risk).toBe(10);
    expect(r.issues[0]).toMatchObject({ code: 'formula_risk', row: 1, column: 1 });
  });
  it('caps details without losing totals', () => {
    const r = analyze(parseCsv('id\n' + Array.from({ length: 1001 }, (_, i) => '=' + i).join('\n')));
    expect(r.issues).toHaveLength(1000);
    expect(r.issueCount).toBe(1001);
    expect(r.countsByCode.formula_risk).toBe(1001);
    expect(r.truncated).toBe(true);
  });
});
