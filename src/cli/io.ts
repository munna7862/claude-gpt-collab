import { constants } from 'node:fs';
import { open, realpath, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { InputError, MAX_INPUT_BYTES, decodeUtf8 } from '../input.js';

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

/**
 * Read a regular file as strict UTF-8 text within the size limit.
 *
 * Reads at most MAX_INPUT_BYTES + 1 bytes from one open handle, so a huge or
 * growing file never loads past the limit. Pipes, devices and other non-regular
 * files are refused (opened non-blocking, so a FIFO cannot hang the read).
 */
export async function readInputFile(path: string): Promise<string> {
  let handle;
  try {
    handle = await open(path, constants.O_RDONLY | constants.O_NONBLOCK);
  } catch (error) {
    throw new InputError(`Cannot read ${path}: ${describe(error)}`);
  }
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) {
      throw new InputError(`Cannot read ${path}: ${stat.isDirectory() ? 'is a directory' : 'not a regular file'}`);
    }
    const buffer = new Uint8Array(MAX_INPUT_BYTES + 1);
    let length = 0;
    while (length < buffer.byteLength) {
      const { bytesRead } = await handle.read(buffer, length, buffer.byteLength - length, length);
      if (bytesRead === 0) break;
      length += bytesRead;
    }
    return decodeUtf8(buffer.subarray(0, length), path);
  } catch (error) {
    if (error instanceof InputError) throw error;
    throw new InputError(`Cannot read ${path}: ${describe(error)}`);
  } finally {
    await handle.close();
  }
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
