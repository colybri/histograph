import { type FileHandle, open } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';

/** Several tiles in a row can share their content, such as those of the open sea. */
export interface Entry {
  tileId: number;
  runLength: number;
  offset: number;
  length: number;
}

const HEADER_BYTES = 127;
/** The format wants the header and the first directory in the first 16 KB. */
const MAX_ROOT_BYTES = 16_384 - HEADER_BYTES;
const WEBP = 4;
const GZIP = 2;
const NO_COMPRESSION = 1;

function varint(value: number, bytes: number[]): void {
  let rest = value;
  while (rest >= 0x80) {
    bytes.push((rest % 0x80) | 0x80);
    rest = Math.floor(rest / 0x80);
  }
  bytes.push(rest);
}

export function encodeDirectory(entries: readonly Entry[]): Buffer {
  const bytes: number[] = [];
  varint(entries.length, bytes);
  let last = 0;
  for (const { tileId } of entries) {
    varint(tileId - last, bytes);
    last = tileId;
  }
  for (const { runLength } of entries) varint(runLength, bytes);
  for (const { length } of entries) varint(length, bytes);
  let end = -1;
  for (const { offset, length } of entries) {
    // Zero means right after the previous one.
    varint(offset === end ? 0 : offset + 1, bytes);
    end = offset + length;
  }
  return gzipSync(Uint8Array.from(bytes));
}

/** The first directory, and the ones it points to when all the entries do not fit in it. */
export function encodeDirectories(entries: readonly Entry[]): { root: Buffer; leaves: Buffer } {
  const single = encodeDirectory(entries);
  if (single.length <= MAX_ROOT_BYTES) return { root: single, leaves: Buffer.alloc(0) };
  for (let size = 4096; ; size *= 2) {
    const leaves: Buffer[] = [];
    const pointers: Entry[] = [];
    let offset = 0;
    for (let i = 0; i < entries.length; i += size) {
      const leaf = encodeDirectory(entries.slice(i, i + size));
      pointers.push({
        tileId: entries[i]?.tileId ?? 0,
        runLength: 0,
        offset,
        length: leaf.length,
      });
      leaves.push(leaf);
      offset += leaf.length;
    }
    const root = encodeDirectory(pointers);
    if (root.length <= MAX_ROOT_BYTES) return { root, leaves: Buffer.concat(leaves) };
  }
}

function encodeHeader(sizes: {
  root: number;
  metadata: number;
  leaves: number;
  data: number;
  entries: readonly Entry[];
  maxZoom: number;
}): Buffer {
  const { root, metadata, leaves, data, entries, maxZoom } = sizes;
  const header = Buffer.alloc(HEADER_BYTES);
  header.write('PMTiles', 'latin1');
  header.writeUInt8(3, 7);
  const metadataOffset = HEADER_BYTES + root;
  const leavesOffset = metadataOffset + metadata;
  const numbers = [
    ...[HEADER_BYTES, root, metadataOffset, metadata, leavesOffset, leaves],
    ...[leavesOffset + leaves, data],
    entries.reduce((total, { runLength }) => total + runLength, 0),
    entries.length,
    new Set(entries.map(({ offset }) => offset)).size,
  ];
  for (const [i, value] of numbers.entries()) header.writeBigUInt64LE(BigInt(value), 8 + i * 8);
  header.set([1, GZIP, NO_COMPRESSION, WEBP, 0, maxZoom], 96);
  for (const [i, degrees] of [-180, -85.0511287, 180, 85.0511287].entries()) {
    header.writeInt32LE(Math.round(degrees * 1e7), 102 + i * 4);
  }
  return header;
}

/**
 * Joins the tiles, already in a file one after another, with the directories that go before
 * them. The entries must be in the order of their ids.
 */
export async function writePmtiles(
  path: string,
  tiles: { path: string; length: number },
  entries: readonly Entry[],
  maxZoom: number,
): Promise<void> {
  const { root, leaves } = encodeDirectories(entries);
  const metadata = gzipSync('{}');
  const header = encodeHeader({
    root: root.length,
    metadata: metadata.length,
    leaves: leaves.length,
    data: tiles.length,
    entries,
    maxZoom,
  });
  let input: FileHandle | undefined;
  const output = await open(path, 'w');
  try {
    input = await open(tiles.path);
    const stream = output.createWriteStream();
    stream.write(Buffer.concat([header, root, metadata, leaves]));
    for await (const chunk of input.createReadStream()) {
      if (!stream.write(chunk)) await new Promise((resolve) => stream.once('drain', resolve));
    }
    await new Promise<void>((resolve, reject) => {
      stream.once('error', reject);
      stream.end(resolve);
    });
  } finally {
    await input?.close().catch(() => undefined);
    await output.close().catch(() => undefined);
  }
}
