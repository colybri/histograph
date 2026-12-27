import { mkdtemp, open, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PMTiles, type RangeResponse, type Source, tileIdToZxy, zxyToTileId } from 'pmtiles';
import { type Entry, writePmtiles } from './pmtiles-writer.ts';
import { roundHeights, stepAt } from './round-heights.ts';

export interface ReliefFile {
  url: string;
  /** The version of the file. The storage refuses the request if it has another one. */
  etag: string;
}

/** Reads parts of a file of 355 GB, which only needs its beginning for the first zooms. */
export class RemoteRanges implements Source {
  readonly #file: ReliefFile;

  constructor(file: ReliefFile) {
    this.#file = file;
  }

  getKey(): string {
    return this.#file.url;
  }

  async getBytes(offset: number, length: number): Promise<RangeResponse> {
    const { url, etag } = this.#file;
    const headers = { range: `bytes=${offset}-${offset + length - 1}`, 'if-match': `"${etag}"` };
    for (let attempt = 1; ; attempt++) {
      try {
        const response = await fetch(url, { headers, signal: AbortSignal.timeout(60_000) });
        if (response.status === 412) throw new Changed(`${url} has changed since ${etag}`);
        if (response.status !== 206) throw new Error(`${url} answered ${response.status}`);
        return { data: await response.arrayBuffer() };
      } catch (error) {
        if (error instanceof Changed || attempt === 4) throw error;
        await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt));
      }
    }
  }
}

class Changed extends Error {}

/** The entries of the first zooms, in the order of the file. */
export async function readEntries(source: Source, maxZoom: number): Promise<Entry[]> {
  const archive = new PMTiles(source);
  const header = await archive.getHeader();
  if (header.maxZoom < maxZoom) throw new Error(`The relief ends in zoom ${header.maxZoom}`);
  const end = zxyToTileId(maxZoom + 1, 0, 0);
  const entries: Entry[] = [];
  const visit = async (offset: number, length: number): Promise<void> => {
    for (const entry of await archive.cache.getDirectory(source, offset, length, header)) {
      if (entry.tileId >= end) return;
      if (entry.runLength === 0) {
        await visit((header.leafDirectoryOffset ?? 0) + entry.offset, entry.length);
      } else {
        const runLength = Math.min(entry.runLength, end - entry.tileId);
        entries.push({ ...entry, runLength, offset: header.tileDataOffset + entry.offset });
      }
    }
  };
  await visit(header.rootDirectoryOffset, header.rootDirectoryLength);
  return entries;
}

/** Consecutive tiles that are asked for together. */
export function groupEntries(entries: readonly Entry[], maxBytes: number): Entry[][] {
  const groups: Entry[][] = [];
  let first: Entry | undefined;
  let last: Entry | undefined;
  for (const entry of entries) {
    const follows = last && entry.offset === last.offset + last.length;
    if (first && follows && entry.offset + entry.length - first.offset <= maxBytes) {
      groups.at(-1)?.push(entry);
    } else {
      groups.push([entry]);
      first = entry;
    }
    last = entry;
  }
  return groups;
}

const GROUP_BYTES = 4_000_000;
/** Groups in progress: enough to keep the processors busy while others download. */
const PARALLEL = 4;

/** Copies the relief up to a zoom, with its heights rounded. */
export async function extractRelief(
  source: Source,
  path: string,
  maxZoom: number,
  onProgress: (done: number, total: number) => void = () => undefined,
): Promise<void> {
  const sourceEntries = await readEntries(source, maxZoom);
  // The same content can appear again later, and then it is not repeated.
  const unique = [...new Map(sourceEntries.map((entry) => [entry.offset, entry])).values()].sort(
    (a, b) => a.offset - b.offset,
  );
  const zooms = new Map(
    // Counting backwards keeps the lowest zoom of those that share a tile.
    sourceEntries.toReversed().map(({ offset, tileId }) => [offset, tileIdToZxy(tileId)[0]]),
  );
  const convert = async (group: Entry[]): Promise<Buffer[]> => {
    const [first, last] = [group[0], group.at(-1)];
    if (!first || !last) return [];
    const length = last.offset + last.length - first.offset;
    const { data } = await source.getBytes(first.offset, length);
    return Promise.all(
      group.map((entry) =>
        roundHeights(
          new Uint8Array(data, entry.offset - first.offset, entry.length),
          stepAt(zooms.get(entry.offset) ?? maxZoom),
        ),
      ),
    );
  };

  const folder = await mkdtemp(join(tmpdir(), 'relief-'));
  try {
    const tilesPath = join(folder, 'tiles');
    const tiles = await open(tilesPath, 'w');
    const places = new Map<number, { offset: number; length: number }>();
    let written = 0;
    try {
      const groups = groupEntries(unique, GROUP_BYTES);
      const running: { group: Entry[]; result: Promise<Buffer[]> }[] = [];
      const start = () => {
        const group = groups.shift();
        if (!group) return;
        const result = convert(group);
        // Its turn to be awaited may come after another one has failed.
        result.catch(() => undefined);
        running.push({ group, result });
      };
      for (let i = 0; i < PARALLEL; i++) start();
      for (let next = running.shift(); next; next = running.shift()) {
        const contents = await next.result;
        start();
        for (const [i, { offset }] of next.group.entries()) {
          const content = contents[i];
          if (!content) throw new Error('A tile is missing');
          places.set(offset, { offset: written, length: content.length });
          await tiles.appendFile(content);
          written += content.length;
        }
        onProgress(places.size, unique.length);
      }
    } finally {
      await tiles.close();
    }
    const entries = sourceEntries.map(({ tileId, runLength, offset }) => {
      const place = places.get(offset);
      if (!place) throw new Error('A tile is missing');
      return { tileId, runLength, ...place };
    });
    await writePmtiles(path, { path: tilesPath, length: written }, entries, maxZoom);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
