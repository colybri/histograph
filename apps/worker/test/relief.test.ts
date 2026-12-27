import { createCipheriv } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Compression, PMTiles, type Source, TileType } from 'pmtiles';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { extractRelief, groupEntries } from '../src/relief/extract.ts';
import { type Entry, encodeDirectories, writePmtiles } from '../src/relief/pmtiles-writer.ts';
import { roundPixels } from '../src/relief/round-heights.ts';

class Bytes implements Source {
  readonly bytes: Uint8Array<ArrayBuffer>;
  constructor(bytes: Uint8Array) {
    this.bytes = new Uint8Array(bytes);
  }
  getKey = () => 'bytes';
  getBytes = async (offset: number, length: number) => ({
    data: this.bytes.buffer.slice(offset, offset + length),
  });
}

let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'relief-test-'));
});
afterAll(() => rm(folder, { recursive: true, force: true }));

/** Terrarium: the height plus 32768 m, as red * 256 + green + blue / 256. */
const pixel = (height: number) => {
  const value = height + 32_768;
  return [Math.floor(value / 256), Math.floor(value) % 256, Math.floor((value % 1) * 256)];
};
const heightOf = ([red = 0, green = 0, blue = 0]: Uint8Array) =>
  red * 256 + green + blue / 256 - 32_768;

const tileOf = (height: number) =>
  sharp(Uint8Array.from([...pixel(height), ...pixel(height)]), {
    raw: { width: 2, height: 1, channels: 3 },
  })
    .webp({ lossless: true })
    .toBuffer();

async function write(name: string, tiles: Buffer[], entries: Entry[], maxZoom: number) {
  const data = join(folder, `${name}-tiles`);
  const path = join(folder, `${name}.pmtiles`);
  await writeFile(data, Buffer.concat(tiles));
  await writePmtiles(path, { path: data, length: Buffer.concat(tiles).length }, entries, maxZoom);
  return path;
}

test('rounds heights, also below the sea', () => {
  const pixels = Uint8Array.from([8848.9, 5.9, 6.1, -430.5].flatMap(pixel));
  const rounded = roundPixels(pixels, 3, 4);
  expect([0, 3, 6, 9].map((i) => heightOf(rounded.subarray(i, i + 3)))).toEqual([8848, 4, 8, -432]);
});

test('asks for consecutive tiles together, up to a size', () => {
  const entry = (offset: number, length: number): Entry => ({
    tileId: offset,
    runLength: 1,
    offset,
    length,
  });
  const groups = groupEntries([entry(0, 5), entry(5, 5), entry(10, 5), entry(20, 5)], 10);
  expect(groups.map((group) => group.map(({ offset }) => offset))).toEqual([[0, 5], [10], [20]]);
});

describe('PMTiles', () => {
  test('needs more than one directory when there are many tiles, and all are found', async () => {
    const count = 21_845; // Zooms 0 to 7.
    // Sizes with no pattern, which the directories cannot compress.
    const sizes = createCipheriv('aes-128-ctr', Buffer.alloc(16), Buffer.alloc(16)).update(
      Buffer.alloc(count),
    );
    const tiles: Buffer[] = [];
    const entries: Entry[] = [];
    let offset = 0;
    for (let tileId = 0; tileId < count; tileId++) {
      const tile = Buffer.alloc(8 + (sizes[tileId] ?? 0), `${tileId} `);
      tiles.push(tile);
      entries.push({ tileId, runLength: 1, offset, length: tile.length });
      offset += tile.length;
    }
    expect(encodeDirectories(entries).leaves.length).toBeGreaterThan(0);

    const path = await write('many', tiles, entries, 7);
    const archive = new PMTiles(new Bytes(await readFile(path)));
    expect(await archive.getHeader()).toMatchObject({
      specVersion: 3,
      numAddressedTiles: count,
      tileType: TileType.Webp,
      tileCompression: Compression.None,
      minZoom: 0,
      maxZoom: 7,
      maxLon: 180,
    });
    expect(await archive.getMetadata()).toEqual({});
    for (const [z, x, y, id] of [
      [0, 0, 0, 0],
      [1, 0, 0, 1],
      [7, 127, 0, count - 1],
    ] as const) {
      const tile = await archive.getZxy(z, x, y);
      expect(new TextDecoder().decode(tile?.data)).toBe(tiles[id]?.toString());
    }
  });

  test('extracts the first zooms with rounded heights, and shared tiles only once', async () => {
    const [low, sea, high] = [await tileOf(1000), await tileOf(1), await tileOf(9)];
    const [a, b, c] = [low.length, sea.length, high.length];
    const path = await write(
      'source',
      [low, sea, high],
      [
        { tileId: 0, runLength: 1, offset: 0, length: a },
        // The four tiles of zoom 1 and the first one of zoom 2.
        { tileId: 1, runLength: 5, offset: a, length: b },
        { tileId: 6, runLength: 1, offset: a + b, length: c },
      ],
      2,
    );
    const output = join(folder, 'output.pmtiles');
    await extractRelief(new Bytes(await readFile(path)), output, 1);

    const archive = new PMTiles(new Bytes(await readFile(output)));
    const header = await archive.getHeader();
    expect(header).toMatchObject({ maxZoom: 1, numAddressedTiles: 5, numTileContents: 2 });
    const heights = [];
    for (const [z, x, y] of [
      [0, 0, 0],
      [1, 0, 0],
      [1, 1, 1],
    ] as const) {
      const tile = await archive.getZxy(z, x, y);
      heights.push(heightOf(await sharp(tile?.data).raw().toBuffer()));
    }
    // To the closest multiple of 32 m.
    expect(heights).toEqual([992, 0, 0]);
    expect(await archive.getZxy(2, 0, 0)).toBeUndefined();
  });
});
