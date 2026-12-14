import { parseArgs } from 'node:util';
import type { Delimiter } from '../types.js';

/** Thrown for invalid command-line usage (exit code 2). */
export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UsageError';
  }
}

export type OutputFormat = 'text' | 'json';

export type CheckCommand = {
  command: 'check';
  file: string;
  delimiter: Delimiter;
  format: OutputFormat;
};

export type CleanCommand = {
  command: 'clean';
  file: string;
  output: string;
  delimiter: Delimiter;
  format: OutputFormat;
  escapeFormulas: boolean;
  trimWhitespace: boolean;
  dropBlankRows: boolean;
};

export type CliCommand = CheckCommand | CleanCommand | { command: 'help' } | { command: 'version' };

export const USAGE = `Usage:
  datasieve check <file.csv> [--delimiter comma|semicolon|tab] [--format text|json]
  datasieve clean <file.csv> --output <new.csv> [--escape-formulas] [--trim] [--drop-blank-rows]
                  [--delimiter comma|semicolon|tab] [--format text|json]
  datasieve --help | --version

check   Report structural problems and formula-risk cells. Exit 0 if none, 1 if any.
clean   Write a transformed copy to a new file (never overwrites). Choose at least one
        transform. Exit 0 if no issues remain afterwards, 1 if some do.
Exit 2  Invalid usage, unreadable or malformed input, or an output file that already exists.`;

const DELIMITER_NAMES: Record<string, Delimiter> = {
  ',': ',',
  comma: ',',
  ';': ';',
  semicolon: ';',
  tab: '\t',
  '\\t': '\t',
  '\t': '\t',
};

function toDelimiter(value: string | undefined): Delimiter {
  if (value === undefined) return ',';
  const delimiter = DELIMITER_NAMES[value.toLowerCase()];
  if (!delimiter) {
    throw new UsageError(`Unsupported --delimiter ${JSON.stringify(value)}; use comma, semicolon or tab`);
  }
  return delimiter;
}

function toFormat(value: string | undefined): OutputFormat {
  if (value === undefined || value === 'text' || value === 'json') return value ?? 'text';
  throw new UsageError(`Unsupported --format ${JSON.stringify(value)}; use text or json`);
}

/** Parse CLI arguments (without the `node` and script entries). */
export function parseCliArgs(argv: readonly string[]): CliCommand {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...argv],
      allowPositionals: true,
      strict: true,
      options: {
        help: { type: 'boolean', short: 'h' },
        version: { type: 'boolean', short: 'v' },
        delimiter: { type: 'string', short: 'd' },
        format: { type: 'string', short: 'f' },
        output: { type: 'string', short: 'o' },
        'escape-formulas': { type: 'boolean' },
        trim: { type: 'boolean' },
        'drop-blank-rows': { type: 'boolean' },
      },
    });
  } catch (error) {
    throw new UsageError((error as Error).message);
  }
  const { values, positionals } = parsed;

  if (values.help) return { command: 'help' };
  if (values.version) return { command: 'version' };

  const [command, file, ...extra] = positionals;
  if (command === undefined) {
    throw new UsageError('Missing command: use "check" or "clean"');
  }
  if (command !== 'check' && command !== 'clean') {
    throw new UsageError(`Unknown command ${JSON.stringify(command)}: use "check" or "clean"`);
  }
  if (file === undefined || file === '') {
    throw new UsageError(`Missing input file for "${command}"`);
  }
  if (extra.length > 0) {
    throw new UsageError(`Unexpected extra arguments: ${extra.join(' ')}`);
  }

  const delimiter = toDelimiter(values.delimiter);
  const format = toFormat(values.format);
  const escapeFormulas = values['escape-formulas'] ?? false;
  const trimWhitespace = values.trim ?? false;
  const dropBlankRows = values['drop-blank-rows'] ?? false;

  if (command === 'check') {
    if (values.output !== undefined || escapeFormulas || trimWhitespace || dropBlankRows) {
      throw new UsageError('--output and transform flags only apply to "clean"');
    }
    return { command, file, delimiter, format };
  }

  if (values.output === undefined || values.output === '') {
    throw new UsageError('"clean" needs --output <new.csv>');
  }
  if (!escapeFormulas && !trimWhitespace && !dropBlankRows) {
    throw new UsageError('"clean" needs at least one of --escape-formulas, --trim, --drop-blank-rows');
  }
  return {
    command,
    file,
    output: values.output,
    delimiter,
    format,
    escapeFormulas,
    trimWhitespace,
    dropBlankRows,
  };
}
