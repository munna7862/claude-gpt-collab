import { assertDelimiter } from './parse.js';
import type { Delimiter, LineEnding } from '../types.js';

export type WriteOptions = {
  delimiter: Delimiter;
  lineEnding: LineEnding;
  /** Prefix the output with a UTF-8 byte order mark. Default false. */
  bom?: boolean;
  /** End the last record with a line ending. Default true. */
  trailingNewline?: boolean;
};

function needsQuotes(field: string, delimiter: Delimiter): boolean {
  return (
    field.includes(delimiter) ||
    field.includes('"') ||
    field.includes('\n') ||
    field.includes('\r')
  );
}

function writeField(field: string, delimiter: Delimiter, isFirst: boolean): string {
  // A leading U+FEFF in the very first field would be read back as a byte order mark.
  const quote = needsQuotes(field, delimiter) || (isFirst && field.startsWith('\uFEFF'));
  return quote ? `"${field.replaceAll('"', '""')}"` : field;
}

/**
 * Serialize records to CSV. Fields containing the delimiter, a quote, CR or LF are
 * quoted, with quotes doubled. A record with a single empty field is written as `""`
 * so it survives a round trip, and a first field starting with U+FEFF is quoted so it
 * is not mistaken for a byte order mark. Every record must have at least one field.
 * `parseCsv(writeCsv(rows, o), o).rows` equals `rows`.
 */
export function writeCsv(rows: string[][], options: WriteOptions): string {
  const { delimiter, lineEnding, bom = false, trailingNewline = true } = options;
  assertDelimiter(delimiter);
  if (lineEnding !== 'LF' && lineEnding !== 'CRLF') {
    throw new TypeError(`Unsupported line ending ${JSON.stringify(lineEnding)}; use "LF" or "CRLF"`);
  }
  const eol = lineEnding === 'CRLF' ? '\r\n' : '\n';

  const lines = rows.map((record, index) => {
    if (!Array.isArray(record) || record.length === 0) {
      throw new RangeError(`Record ${index + 1} has no fields`);
    }
    for (const field of record) {
      if (typeof field !== 'string') {
        throw new TypeError(`Record ${index + 1} contains a non-string field`);
      }
    }
    if (record.length === 1 && record[0] === '') {
      return '""';
    }
    return record.map((field, col) => writeField(field, delimiter, index === 0 && col === 0)).join(delimiter);
  });

  let out = lines.join(eol);
  if (trailingNewline && lines.length > 0) {
    out += eol;
  }
  return (bom ? '﻿' : '') + out;
}
