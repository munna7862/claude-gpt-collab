export type { Delimiter, LineEnding } from './types.js';
export { CsvParseError, assertDelimiter, parseCsv } from './csv/parse.js';
export type { ParsedCsv } from './csv/parse.js';
export { writeCsv } from './csv/write.js';
export type { WriteOptions } from './csv/write.js';

/** Package version, kept in sync with package.json. */
export const VERSION = '0.1.0';

export { analyze } from './checks/index.js';
export type { Issue, Report } from './checks/index.js';
export { sanitize } from './sanitize.js';
export type { SanitizeOptions, SanitizeCounts } from './sanitize.js';
