import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PMTiles, type Source, zxyToTileId } from 'pmtiles';
import sharp from 'sharp';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { writePmtiles } from '../src/relief/pmtiles-writer.ts';
import { tilesAround } from '../src/terrain/extract.ts';
import { publishTerrain, type TerrainFile } from '../src/terrain/publish.ts';
import type { Storage } from '../src/tiles/storage.ts';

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
  folder = await mkdtemp(join(tmpdir(), 'terrain-test-'));
});
afterAll(() => rm(folder, { recursive: true, force: true }));

/** Terrarium: the height plus 32768 m, as red * 256 + green + blue / 256. */
const tileOf = (...heights: number[]) =>
  sharp(
    Uint8Array.from(
      heights.flatMap((height) => [(height + 32_768) >> 8, (height + 32_768) & 255, 0]),
    ),
    { raw: { width: heights.length, height: 1, channels: 3 } },
  )
    .webp({ lossless: true })
    .toBuffer();

const HILLS: [number, number] = [16.15, 41.3];
const PLAIN: [number, number] = [5, 52];
const OCEAN: [number, number] = [-30, 40];

/** All the heights: the same tile in every zoom around the hills, and another in the plain. */
async function heights(): Promise<PMTiles> {
  const tiles = [await tileOf(0, 0, 12, 480), await tileOf(3, 9)] as const;
  const places = new Map<number, 0 | 1>();
  for (const [z, x, y] of tilesAround(PLAIN)) places.set(zxyToTileId(z, x, y), 1);
  for (const [z, x, y] of tilesAround(HILLS)) places.set(zxyToTileId(z, x, y), 0);
  const entries = [...places]
    .sort(([a], [b]) => a - b)
    .map(([tileId, which]) => ({
      ...{ tileId, runLength: 1, length: tiles[which].length },
      offset: which ? tiles[0].length : 0,
    }));
  const [data, path] = [join(folder, 'tiles'), join(folder, 'all.pmtiles')];
  await writeFile(data, Buffer.concat(tiles));
  await writePmtiles(path, { path: data, length: tiles[0].length + tiles[1].length }, entries, 12);
  return new PMTiles(new Bytes(await readFile(path)));
}

class Memory implements Storage {
  readonly files = new Map<string, Buffer | string>();
  async put(path: string, data: Buffer | Blob | string) {
    if (data instanceof Blob) throw new Error('Not expected');
    this.files.set(path, data);
  }
  get = async (path: string) => this.files.get(path)?.toString();
  terrain = (): TerrainFile => JSON.parse(String(this.files.get('terrain.json')));
}

test('takes the tiles around a point, also across the end of the map', () => {
  const tiles = tilesAround([179.99, 0.1]);
  const closest = tiles.filter(([z]) => z === 12);
  expect(closest).toHaveLength(25);
  expect(new Set(closest.map(([, x]) => x))).toEqual(new Set([4093, 4094, 4095, 0, 1]));
  // There is nothing beyond the pole.
  expect(tilesAround([0, 85.05]).filter(([z]) => z === 12)).toHaveLength(15);
});

test('prepares the ground of the battles and the sieges, each place only once', async () => {
  const archive = await heights();
  const storage = new Memory();
  const event = (kind: string, point: [number, number]) => ({ kind, point });
  storage.files.set(
    'events/1.json',
    JSON.stringify([
      event('battle', HILLS),
      event('siege', HILLS),
      event('battle', PLAIN),
      event('battle', OCEAN),
      event('treaty', [1, 1]),
    ]),
  );
  await publishTerrain(storage, 'events/1.json', archive);
  const { places, minZoom, maxZoom } = storage.terrain();
  expect([minZoom, maxZoom]).toEqual([9, 12]);
  // There is nothing to see where it is flat, nor in the open sea.
  expect(places).toEqual({
    '16.15,41.3': { low: 0, high: 480, sea: true, tiles: expect.stringMatching(/^terrain\//) },
    '5,52': null,
    '-30,40': null,
  });
  const file = storage.files.get(places['16.15,41.3']?.tiles ?? '');
  const own = new PMTiles(new Bytes(file as Buffer));
  const [z = 0, x = 0, y = 0] = tilesAround(HILLS).at(-1) ?? [];
  expect(await own.getZxy(z, x, y)).toBeDefined();
  expect(await own.getZxy(z, x + 9, y)).toBeUndefined();

  // What is already there is not prepared again, and what is no longer needed goes away.
  storage.files.set('events/2.json', JSON.stringify([event('battle', HILLS)]));
  const unreachable = new PMTiles({
    getKey: () => 'none',
    getBytes: () => Promise.reject(new Error('It asked for the heights')),
  });
  await publishTerrain(storage, 'events/2.json', unreachable);
  expect(Object.keys(storage.terrain().places)).toEqual(['16.15,41.3']);
});
