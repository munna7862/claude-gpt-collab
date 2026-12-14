import { describe, expect, it } from 'vitest';
import { UsageError, parseCliArgs } from '../../src/cli/args.js';

describe('parseCliArgs', () => {
  it('parses check with defaults', () => {
    expect(parseCliArgs(['check', 'in.csv'])).toEqual({
      command: 'check',
      file: 'in.csv',
      delimiter: ',',
      format: 'text',
    });
  });

  it.each([
    ['comma', ','],
    [',', ','],
    ['semicolon', ';'],
    ['SEMICOLON', ';'],
    [';', ';'],
    ['tab', '\t'],
    ['\\t', '\t'],
    ['\t', '\t'],
  ])('maps --delimiter %j', (value, expected) => {
    expect(parseCliArgs(['check', 'a.csv', '--delimiter', value])).toMatchObject({ delimiter: expected });
  });

  it('parses json format and short flags', () => {
    expect(parseCliArgs(['check', 'a.csv', '-f', 'json', '-d', 'tab'])).toMatchObject({
      format: 'json',
      delimiter: '\t',
    });
  });

  it('parses clean with transforms', () => {
    expect(
      parseCliArgs(['clean', 'in.csv', '-o', 'out.csv', '--escape-formulas', '--drop-blank-rows']),
    ).toEqual({
      command: 'clean',
      file: 'in.csv',
      output: 'out.csv',
      delimiter: ',',
      format: 'text',
      escapeFormulas: true,
      trimWhitespace: false,
      dropBlankRows: true,
    });
    expect(parseCliArgs(['clean', 'in.csv', '--output=out.csv', '--trim'])).toMatchObject({
      trimWhitespace: true,
      escapeFormulas: false,
    });
  });

  it('returns help and version', () => {
    expect(parseCliArgs(['--help'])).toEqual({ command: 'help' });
    expect(parseCliArgs(['-h'])).toEqual({ command: 'help' });
    expect(parseCliArgs(['--version'])).toEqual({ command: 'version' });
  });

  it.each([
    [[], /Missing command/],
    [['scan', 'a.csv'], /Unknown command "scan"/],
    [['check'], /Missing input file/],
    [['check', ''], /Missing input file/],
    [['check', 'a.csv', 'b.csv'], /Unexpected extra arguments: b.csv/],
    [['check', 'a.csv', '--delimiter', '|'], /Unsupported --delimiter "\|"/],
    [['check', 'a.csv', '--format', 'xml'], /Unsupported --format "xml"/],
    [['check', 'a.csv', '--output', 'b.csv'], /only apply to "clean"/],
    [['check', 'a.csv', '--trim'], /only apply to "clean"/],
    [['clean', 'a.csv', '--trim'], /needs --output/],
    [['clean', 'a.csv', '--output', '', '--trim'], /needs --output/],
    [['clean', 'a.csv', '-o', 'b.csv'], /at least one of/],
    [['check', 'a.csv', '--bogus'], /bogus/],
  ])('rejects %j', (argv, message) => {
    expect(() => parseCliArgs(argv)).toThrow(UsageError);
    expect(() => parseCliArgs(argv)).toThrow(message);
  });
});
