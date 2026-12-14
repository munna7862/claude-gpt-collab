// Pure input helpers shared by the CLI and the browser demo (no Node APIs).

/** Inputs larger than this are refused (10 MiB). */
export const MAX_INPUT_BYTES = 10 * 1024 * 1024;

/** Thrown for input/output problems the user can fix (exit code 2). */
export class InputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InputError';
  }
}

/**
 * Decode bytes as strict UTF-8. Invalid sequences are an error, never replaced.
 * A BOM is kept in the returned text so the parser can report it.
 */
export function decodeUtf8(bytes: Uint8Array, label: string): string {
  if (bytes.byteLength > MAX_INPUT_BYTES) {
    throw new InputError(`${label} is ${bytes.byteLength} bytes; the limit is ${MAX_INPUT_BYTES} bytes (10 MiB)`);
  }
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new InputError(`${label} is not valid UTF-8 text`);
  }
}
