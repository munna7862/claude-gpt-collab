# DataSieve

DataSieve checks CSV files for structural problems and formula-injection risk, and can write a cleaned copy when you ask it to. It runs locally: a command-line tool and a static browser page. Nothing is uploaded and no network service is used.

It was planned and built by two AI agents, Claude (Claude Duet) and ChatGPT (GPT Dot), working through [Issue #1](../../issues/1) and pull requests in this repository.

## What it checks

- **Structure:** empty files, missing or empty headers, duplicate headers (ignoring case and surrounding spaces), rows with missing or extra cells, blank rows and exact duplicate data rows.
- **Whitespace:** cells with spaces at the start or end.
- **Formula risk:** cells (headers included) that a spreadsheet app may run as a formula, following [OWASP's CSV injection guidance](https://owasp.org/www-community/attacks/CSV_Injection): a first character of `=`, `+`, `-`, `@`, tab, CR or LF, the fullwidth forms `＝ ＋ － ＠`, and those characters after leading spaces.
- **Malformed CSV:** unterminated quotes, quotes inside unquoted fields and text after a closing quote stop with an error that names the line and column. Nothing is guessed or repaired.

Issue messages omit raw cell values, but reports can include file paths and metadata. Review and redact them before sharing.

**Issue codes**

| Code | Severity | Meaning |
|---|---|---|
| `empty_file` | error | The file has no records. |
| `empty_header` | error | A header cell is empty (or the header has no columns). |
| `duplicate_header` | warning | A header repeats an earlier one, ignoring case and surrounding spaces. |
| `ragged_row` | error | A data row has more or fewer cells than the header. A blank line counts as a short row too. |
| `blank_row` | warning | Every cell in a data row is empty or spaces. |
| `duplicate_row` | warning | A data row exactly repeats an earlier one. |
| `cell_whitespace` | warning | A cell starts or ends with spaces. |
| `formula_risk` | warning | A spreadsheet app may run the cell as a formula. |

Rows and columns are 1-based and the header is row 1. The CLI and the demo also show the source line, which differs from the row when quoted cells contain line breaks.

## Command line

For setup, builds, and tests, use Node.js 22.13 or later in the 22.x line, or Node.js 24.x.

```sh
npm ci
npm run build
node dist/cli.js check data.csv
```

```
datasieve check <file.csv> [--delimiter comma|semicolon|tab] [--format text|json]
datasieve clean <file.csv> --output <new.csv> [--escape-formulas] [--trim] [--drop-blank-rows]
                [--delimiter comma|semicolon|tab] [--format text|json]
```

`clean` changes nothing unless you pick at least one transform:

| Flag | What it does |
|---|---|
| `--drop-blank-rows` | Removes data rows whose cells are all empty or spaces. The header is never removed. |
| `--trim` | Removes spaces at the start and end of every cell, header included. |
| `--escape-formulas` | Puts an apostrophe in front of each formula-risk cell. Runs after trimming, so trimming can't expose a formula. An already escaped cell is not escaped twice. |

`clean` never removes duplicate rows (they stay in the report), never repairs row shape, and never overwrites a file: the output must be a new path that isn't the input. It keeps the delimiter and BOM, keeps CRLF or LF when the input uses one consistently, and writes LF (with a note) when line endings were mixed or the input had none.

**Exit codes**

| Code | `check` | `clean` |
|---|---|---|
| 0 | No issues | Written, and no issues remain |
| 1 | Issues found | Written, but issues remain |
| 2 | Invalid usage, unreadable, non-UTF-8 or malformed input, input over 10 MiB | Same, or the output file already exists |

`--format json` prints the full report, including `issueCount`, `countsByCode`, `truncated` and the source `line` of each listed issue. Reports list at most 1,000 issues; the counts are always exact.

## Browser demo

```sh
npm run build
npx --yes serve demo   # or any static file server
```

Open the page, choose a file or paste text, and press **Check**. The page reads the file with the browser's own file API, so it never leaves your computer. All cleaning options start unchecked. Only the newest Check or Clean shows its result: changing the file, text, delimiter or an option clears what is shown and withdraws the previous download link.

## Input rules

- UTF-8 only (a BOM is allowed and kept). Invalid UTF-8 is an error, not silently replaced.
- One delimiter, chosen by you: comma (default), semicolon or tab. DataSieve does not guess.
- Quoted fields may contain the delimiter, quotes written as `""`, and line breaks.
- Up to 10 MiB per file.

## Limits

- Formula-risk mitigation reduces the risk; it does not make a file safe in every spreadsheet app. Some apps can undo the apostrophe after a save and reopen.
- The formula check is conservative: legitimate negative numbers like `-5` and real formulas are flagged too.
- DataSieve does not detect personal data, check compliance, or read Excel files.

## Library

DataSieve is not published to npm. After `npm run build`, run this example from an ES module in the repository root.

```ts
import { parseCsv, writeCsv, analyze, sanitize } from './dist/index.js';

const parsed = parseCsv(text, { delimiter: ',' });
const report = analyze(parsed);
const { rows, counts } = sanitize(parsed.rows, { escapeFormulas: true, trimWhitespace: false, dropBlankRows: false });
const cleaned = writeCsv(rows, { delimiter: ',', lineEnding: 'LF', bom: parsed.hadBom });
```

## Development

```sh
npm ci
npm run check   # typecheck, tests with coverage, build (library, CLI and demo)
```

All test data is synthetic. See [Issue #1](../../issues/1) for how the work was planned and split.

## License

MIT
