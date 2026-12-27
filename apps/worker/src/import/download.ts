import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { inflateRawSync } from 'node:zlib';

export interface RemoteFile {
  url: string;
  /** The import is repeatable: a file that changes at its address is an error. */
  sha256: string;
}

const folder = process.env.DOWNLOADS_DIR ?? join(tmpdir(), 'histograph');
const digest = (data: Buffer) => createHash('sha256').update(data).digest('hex');

/** Tries again when the server is busy or the connection drops, but not when the file is missing. */
export async function fetchFile(url: string, waits = [2_000, 8_000, 30_000]): Promise<Buffer> {
  for (let attempt = 0; ; attempt++) {
    let problem: Error;
    try {
      const response = await fetch(url);
      if (response.ok) return Buffer.from(await response.arrayBuffer());
      problem = new Error(`${url} answered ${response.status}`);
      if (response.status < 500 && response.status !== 429) attempt = waits.length;
    } catch (cause) {
      problem = new Error(`${url} could not be downloaded`, { cause });
    }
    const pause = waits[attempt];
    if (pause === undefined) throw problem;
    console.warn(`${problem.message}. Trying again in ${pause / 1000} s`);
    await wait(pause);
  }
}

/** Downloads a file once and keeps it, named by its hash. */
export async function download({ url, sha256 }: RemoteFile): Promise<Buffer> {
  const path = join(folder, sha256);
  const stored = await readFile(path).catch(() => undefined);
  if (stored && digest(stored) === sha256) return stored;

  console.log(`Downloading ${url}`);
  const data = await fetchFile(url);
  const found = digest(data);
  if (found !== sha256) throw new Error(`${url} has changed: its SHA-256 is ${found}`);

  await mkdir(folder, { recursive: true });
  await writeFile(`${path}.part`, data);
  await rename(`${path}.part`, path);
  return data;
}

/** The content of a zip that holds a single file. */
export function unzipSingle(zip: Buffer): Buffer {
  // The index at the end has the sizes, which the header before the data may lack.
  const end = zip.lastIndexOf(Buffer.from('PK\x05\x06'));
  if (end < 0 || zip.readUInt16LE(end + 10) !== 1) {
    throw new Error('Expected a zip with exactly one file');
  }
  const entry = zip.readUInt32LE(end + 16);
  const method = zip.readUInt16LE(entry + 10);
  const size = zip.readUInt32LE(entry + 20);
  const header = zip.readUInt32LE(entry + 42);
  const start = header + 30 + zip.readUInt16LE(header + 26) + zip.readUInt16LE(header + 28);
  const data = zip.subarray(start, start + size);
  if (method === 0) return data;
  if (method === 8) return inflateRawSync(data);
  throw new Error(`Unknown zip compression method ${method}`);
}
