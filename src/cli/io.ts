import { readFile, realpath, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { InputError, decodeUtf8 } from '../input.js';

export { InputError, MAX_INPUT_BYTES, decodeUtf8 } from '../input.js';

function describe(error: unknown): string {
  const code = (error as NodeJS.ErrnoException).code;
  switch (code) {
    case 'ENOENT':
      return 'file not found';
    case 'EACCES':
    case 'EPERM':
      return 'permission denied';
    case 'EISDIR':
      return 'is a directory';
    case 'EEXIST':
      return 'already exists; choose a new output file (DataSieve never overwrites)';
    default:
      return code ?? 'unexpected error';
  }
}

/** Read a file as strict UTF-8 text within the size limit. */
export async function readInputFile(path: string): Promise<string> {
  let bytes: Uint8Array;
  try {
    bytes = await readFile(path);
  } catch (error) {
    throw new InputError(`Cannot read ${path}: ${describe(error)}`);
  }
  return decodeUtf8(bytes, path);
}

async function canonical(path: string): Promise<string> {
  try {
    return await realpath(path);
  } catch {
    return resolve(path);
  }
}

/** Write text to a new file. Fails if it exists or is the input file. */
export async function writeNewFile(path: string, text: string, inputPath: string): Promise<void> {
  if ((await canonical(path)) === (await canonical(inputPath))) {
    throw new InputError('The output file must be different from the input file');
  }
  try {
    await writeFile(path, text, { encoding: 'utf8', flag: 'wx' });
  } catch (error) {
    throw new InputError(`Cannot write ${path}: ${describe(error)}`);
  }
}
