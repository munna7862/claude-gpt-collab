/** Field delimiter accepted by the parser and writer. No sniffing: callers choose one. */
export type Delimiter = ',' | ';' | '\t';

/** Line ending used when writing CSV. */
export type LineEnding = 'LF' | 'CRLF';
