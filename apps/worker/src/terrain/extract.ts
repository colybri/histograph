import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { type PMTiles, zxyToTileId } from 'pmtiles';
import sharp from 'sharp';
import { type Entry, writePmtiles } from '../relief/pmtiles-writer.ts';
import { roundHeights } from '../relief/round-heights.ts';

type Point = readonly [longitude: number, latitude: number];

/**
 * How many tiles there are on each side of the one with the point, at each zoom. In 3D what is far
 * is drawn with the lower zooms, up to the horizon.
 */
const RINGS = [
  [9, 1],
  [10, 2],
  [11, 2],
  [12, 2],
] as const;
export const [MIN_ZOOM, MAX_ZOOM] = [9, 12];
/** A step that nobody sees in a map does show on a plain in 3D, so it is less than there. */
const STEP_METRES = 1;
/** With less than this from the lowest point to the highest one, there is nothing to see in 3D. */
const FLAT_METRES = 30;
/** A part of the ground that is exactly at zero, to call it the sea. */
const SEA_SHARE = 0.01;
/** Enough to not wait for them one by one. */
const PARALLEL = 8;
const TERRARIUM_ZERO = 32_768;

/** The heights around the point, in metres. */
export interface Ground {
  low: number;
  high: number;
  sea: boolean;
}

/** The tiles around a point, from the farthest zoom to the closest one. */
export function tilesAround([longitude, latitude]: Point): [z: number, x: number, y: number][] {
  return RINGS.flatMap(([z, ring]) => {
    const size = 2 ** z;
    const angle = (latitude * Math.PI) / 180;
    const column = Math.floor(((longitude + 180) / 360) * size);
    const row = Math.floor(((1 - Math.asinh(Math.tan(angle)) / Math.PI) / 2) * size);
    const steps = Array.from({ length: ring * 2 + 1 }, (_, i) => i - ring);
    return steps.flatMap((down) =>
      steps
        // Going round the world by the east or by the west.
        .map((right): [number, number, number] => [z, (column + right + size) % size, row + down])
        .filter(([, , y]) => y >= 0 && y < size),
    );
  });
}

/** Writes in a folder the ground around a point. Null if it is flat or open sea. */
export async function extractTerrain(
  archive: PMTiles,
  point: Point,
  folder: string,
): Promise<{ path: string; ground: Ground } | null> {
  const tiles: { tileId: number; content: Buffer; heights: Heights | null }[] = [];
  const queue = tilesAround(point);
  const work = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [z, x, y] = next;
      const tile = await archive.getZxy(z, x, y);
      // There is none in the open sea.
      if (!tile) continue;
      const content = new Uint8Array(tile.data);
      tiles.push({
        tileId: zxyToTileId(z, x, y),
        content: await roundHeights(content, STEP_METRES),
        heights: z === MAX_ZOOM ? await readHeights(content) : null,
      });
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, work));

  const ground = groundOf(tiles.flatMap(({ heights }) => heights ?? []));
  if (!ground || ground.high - ground.low < FLAT_METRES) return null;
  tiles.sort((a, b) => a.tileId - b.tileId);
  let offset = 0;
  const entries: Entry[] = tiles.map(({ tileId, content }) => {
    const entry = { tileId, runLength: 1, offset, length: content.length };
    offset += content.length;
    return entry;
  });
  const [data, path] = [join(folder, 'tiles'), join(folder, 'terrain.pmtiles')];
  await writeFile(data, Buffer.concat(tiles.map(({ content }) => content)));
  await writePmtiles(path, { path: data, length: offset }, entries, MAX_ZOOM);
  return { path, ground };
}

interface Heights {
  low: number;
  high: number;
  /** Of its pixels, how many are exactly at zero. */
  sea: number;
}

async function readHeights(tile: Uint8Array): Promise<Heights> {
  const { data, info } = await sharp(tile).raw().toBuffer({ resolveWithObject: true });
  let [low, high, zeros] = [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 0];
  for (let i = 0; i < data.length; i += info.channels) {
    const [red = 0, green = 0, blue = 0] = [data[i], data[i + 1], data[i + 2]];
    const height = red * 256 + green + blue / 256 - TERRARIUM_ZERO;
    if (height < low) low = height;
    if (height > high) high = height;
    if (height === 0) zeros++;
  }
  return { low, high, sea: zeros / (info.width * info.height) };
}

function groundOf(tiles: readonly Heights[]): Ground | null {
  if (!tiles.length) return null;
  return {
    low: Math.round(Math.min(...tiles.map(({ low }) => low))),
    high: Math.round(Math.max(...tiles.map(({ high }) => high))),
    sea: tiles.reduce((total, { sea }) => total + sea, 0) / tiles.length > SEA_SHARE,
  };
}
