import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';

export interface RemoteFile {
  url: string;
  /** The import is repeatable: a file that changes at its address is an error. */
  sha256: string;
}

const folder = process.env.DOWNLOADS_DIR ?? join(tmpdir(), 'histograph');
const digest = (data: Buffer) => createHash('sha256').update(data).digest('hex');

/** Downloads a file once and keeps it, named by its hash. */
export async function download({ url, sha256 }: RemoteFile): Promise<Buffer> {
  const path = join(folder, sha256);
  const stored = await readFile(path).catch(() => undefined);
  if (stored && digest(stored) === sha256) return stored;

  console.log(`Downloading ${url}`);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  const data = Buffer.from(await response.arrayBuffer());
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
