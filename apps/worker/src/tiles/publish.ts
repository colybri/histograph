import { createHash } from 'node:crypto';
import type { Database } from '@histograph/db';
import { type BaseFiles, buildBase } from './base.ts';
import { buildCities } from './cities.ts';
import { buildDisputes } from './disputes.ts';
import type { Storage } from './storage.ts';
import { buildEpoch, prepareTerritories } from './territories.ts';
import { heaviestTile } from './tile-size.ts';

/** The only file with a fixed name. It says where the others are. */
export interface Manifest {
  base: string;
  cities: string;
  disputes: string;
  /** In order, and without gaps. Without files, there is no data for those years. */
  epochs: { from: number; to: number; files: { tiles: string; index: string } | null }[];
  sources: { title: string; url: string; license: string; attribution: string }[];
}

/** From the budget in docs/architecture/README.md. */
const MAX_TILE_BYTES = 200_000;

export interface PublishSummary {
  epochs: number;
  bytes: number;
  heaviestTile: number;
}

/**
 * Builds the tiles of every epoch and uploads them. The manifest goes last, so a map that is
 * open keeps working with the files of the previous one.
 */
export async function publishTiles(
  database: Database,
  storage: Storage,
  baseFiles: BaseFiles,
): Promise<PublishSummary> {
  let bytes = 0;
  let heaviest = 0;
  const put = async (folder: string, extension: 'pmtiles' | 'json', data: Buffer | string) => {
    const hash = createHash('sha256').update(data).digest('hex').slice(0, 16);
    const path = `${folder}/${hash}.${extension}`;
    const type = extension === 'json' ? 'application/json' : 'application/vnd.pmtiles';
    await storage.put(path, data, { type, immutable: true });
    bytes += data.length;
    return path;
  };
  const putTiles = async (folder: string, tiles: Buffer) => {
    const size = await heaviestTile(tiles);
    if (size > MAX_TILE_BYTES) {
      throw new Error(
        `A tile of ${folder} weighs ${size} bytes, over the limit of ${MAX_TILE_BYTES}`,
      );
    }
    heaviest = Math.max(heaviest, size);
    return put(folder, 'pmtiles', tiles);
  };

  const base = await putTiles('base', await buildBase(baseFiles));
  const cities = await put('cities', 'json', JSON.stringify(await buildCities(database)));
  const disputes = await put('disputes', 'json', JSON.stringify(await buildDisputes(database)));

  // One connection, because the prepared territories live in a temporary table. Tippecanoe
  // already uses every processor, so building several epochs at once would not be faster.
  const epochs = await database.connection().execute(async (connection) => {
    const published: Manifest['epochs'] = [];
    for (const epoch of await prepareTerritories(connection)) {
      const built = await buildEpoch(connection, epoch);
      const files = built && {
        tiles: await putTiles('territories', built.tiles),
        index: await put('territories', 'json', JSON.stringify(built.index)),
      };
      published.push({ ...epoch, files: files ?? null });
    }
    return published;
  });

  const sources = await database
    .selectFrom('source')
    .select(['title', 'url', 'license', 'attribution'])
    .orderBy('code')
    .execute();
  const manifest: Manifest = { base, cities, disputes, epochs, sources };
  await storage.put('manifest.json', JSON.stringify(manifest), {
    type: 'application/json',
    immutable: false,
  });
  return { epochs: epochs.length, bytes, heaviestTile: heaviest };
}
