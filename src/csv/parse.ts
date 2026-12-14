import type { Delimiter, LineEnding } from '../types.js';

export type { Delimiter, LineEnding } from '../types.js';

/** Result of parsing CSV text. */
export type ParsedCsv = {
  /** All records, header first. A final line ending does not add an empty record. */
  rows: string[][];
  /** 1-based source line on which each record starts (same length as `rows`). */
  rowLines: number[];
  /** Record terminators seen outside quoted fields. */
  lineEnding: LineEnding | 'mixed' | 'none';
  /** Whether the text started with a UTF-8 byte order mark (U+FEFF), which is removed. */
  hadBom: boolean;
  /** The delimiter used. */
  delimiter: Delimiter;
};

/** Thrown for malformed CSV. `line` and `column` are 1-based source positions. */
export class CsvParseError extends Error {
  readonly line: number;
  readonly column: number;

  constructor(message: string, line: number, column: number) {
    super(`${message} (line ${line}, column ${column})`);
    this.name = 'CsvParseError';
    this.line = line;
    this.column = column;
  }
}

const DELIMITERS: readonly string[] = [',', ';', '\t'];

/** Throws a TypeError unless `value` is one of the supported delimiters. */
export function assertDelimiter(value: unknown): asserts value is Delimiter {
  if (typeof value !== 'string' || !DELIMITERS.includes(value)) {
    throw new TypeError(
      `Unsupported delimiter ${JSON.stringify(value)}; use one of "," ";" or a tab`,
    );
  }
}

const enum State {
  FieldStart,
  Unquoted,
  Quoted,
  AfterQuote,
}

/**
 * Parse CSV text (RFC 4180 style) with an explicit delimiter (default comma).
 *
 * - Fields may be quoted with `"`; a doubled `""` inside a quoted field is a literal quote.
 * - Quoted fields may contain delimiters and line breaks.
 * - Records end at LF or CRLF outside quotes. A lone CR outside quotes is kept as data.
 * - A `"` inside an unquoted field, text after a closing quote, and an unterminated
 *   quoted field are errors. Nothing is guessed or repaired.
 */
export function parseCsv(text: string, options: { delimiter?: Delimiter } = {}): ParsedCsv {
  // Default only when the option is absent; null or any other value must fail.
  const delimiter = options.delimiter === undefined ? ',' : options.delimiter;
  assertDelimiter(delimiter);
  if (typeof text !== 'string') {
    throw new TypeError('CSV input must be a string');
  }

  const hadBom = text.charCodeAt(0) === 0xfeff;
  const src = hadBom ? text.slice(1) : text;

  const rows: string[][] = [];
  const rowLines: number[] = [];
  let lf = 0;
  let crlf = 0;

  let record: string[] = [];
  let field = '';
  let state = State.FieldStart;
  let inRecord = false;
  let recordLine = 1;

  let line = 1;
  let column = 0; // column of the current character, 1-based once incremented
  let quoteLine = 1;
  let quoteColumn = 1;

  const endField = (): void => {
    record.push(field);
    field = '';
  };
  const endRecord = (): void => {
    endField();
    rows.push(record);
    rowLines.push(recordLine);
    record = [];
    inRecord = false;
    state = State.FieldStart;
  };

  for (let i = 0; i < src.length; i++) {
    const ch = src[i] as string;
    column++;

    if (!inRecord) {
      inRecord = true;
      recordLine = line;
    }

    // A record terminator: LF, or CR immediately followed by LF.
    const isLf = ch === '\n';
    const isCrlf = ch === '\r' && src[i + 1] === '\n';

    switch (state) {
      case State.Quoted:
        if (ch === '"') {
          if (src[i + 1] === '"') {
            field += '"';
            i++;
            column++;
          } else {
            state = State.AfterQuote;
          }
        } else {
          field += ch;
        }
        break;

      case State.FieldStart:
        if (ch === '"') {
          state = State.Quoted;
          quoteLine = line;
          quoteColumn = column;
          break;
        }
        state = State.Unquoted;
      // falls through
      case State.Unquoted:
        if (ch === delimiter) {
          endField();
          state = State.FieldStart;
        } else if (isLf || isCrlf) {
          // handled below
        } else if (ch === '"') {
          throw new CsvParseError('Unexpected quote inside an unquoted field', line, column);
        } else {
          field += ch;
        }
        break;

      case State.AfterQuote:
        if (ch === delimiter) {
          endField();
          state = State.FieldStart;
        } else if (!isLf && !isCrlf) {
          throw new CsvParseError('Unexpected character after a closing quote', line, column);
        }
        break;
    }

    if (isLf || isCrlf) {
      if (isCrlf) {
        i++; // consume the LF
      }
      if (state !== State.Quoted) {
        if (isCrlf) crlf++;
        else lf++;
        endRecord();
      } else if (isCrlf) {
        field += '\n';
      }
      line++;
      column = 0;
    }
  }

  if (state === State.Quoted) {
    throw new CsvParseError('Unterminated quoted field', quoteLine, quoteColumn);
  }
  if (inRecord) {
    endRecord();
  }

  const lineEnding = lf && crlf ? 'mixed' : crlf ? 'CRLF' : lf ? 'LF' : 'none';
  return { rows, rowLines, lineEnding, hadBom, delimiter };
}
