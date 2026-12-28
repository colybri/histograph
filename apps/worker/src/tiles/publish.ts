import { createHash } from 'node:crypto';
import type { Database } from '@histograph/db';
import { type BaseFiles, buildBase } from './base.ts';
import { buildCampaigns } from './campaigns.ts';
import { buildCities } from './cities.ts';
import { buildDisputes } from './disputes.ts';
import { overlap, type Period, planEpochs } from './epochs.ts';
import { buildEvents } from './events.ts';
import { buildPlaceNames } from './place-names.ts';
import { buildRoutes } from './routes.ts';
import type { Storage } from './storage.ts';
import { buildEpoch, prepareTerritories, readPeriods } from './territories.ts';
import { heaviestTile } from './tile-size.ts';
import { buildWars } from './wars.ts';

/** The only file with a fixed name. It says where the others are. */
export interface Manifest {
  base: string;
  cities: string;
  sites: string;
  disputes: string;
  toponyms: string;
  ethnonyms: string;
  routes: string;
  events: string;
  wars: string;
  campaigns: string;
  /** In order, and without gaps. Without files, there is no data for those years. */
  epochs: { from: number; to: number; files: { tiles: string; index: string } | null }[];
  sources: { title: string; url: string; license: string; attribution: string }[];
}

/** From the budget in docs/architecture/README.md. */
const MAX_TILE_BYTES = 200_000;

export interface PublishSummary {
  /** The ones that had to be built. */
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
  const upload = new Upload(storage);
  const base = await upload.tiles('base', await buildBase(baseFiles));
  return publish(database, upload, base, null);
}

/**
 * Publishes the map again after some changes. Only the epochs with years whose borders have
 * changed are built. Returns nothing if the map has never been published.
 */
export async function updateTiles(
  database: Database,
  storage: Storage,
  changed: readonly Period[],
): Promise<PublishSummary | undefined> {
  const file = await storage.get('manifest.json');
  if (file === undefined) return undefined;
  const { base, epochs } = JSON.parse(file) as Manifest;
  return publish(database, new Upload(storage), base, { epochs, changed });
}

async function publish(
  database: Database,
  upload: Upload,
  base: string,
  previous: { epochs: Manifest['epochs']; changed: readonly Period[] } | null,
): Promise<PublishSummary> {
  const cities = await upload.json('cities', await buildCities(database));
  const sites = await upload.json('sites', await buildCities(database, 'site'));
  const disputes = await upload.json('disputes', await buildDisputes(database));
  const toponyms = await upload.json('toponyms', await buildPlaceNames(database, 'toponym'));
  const ethnonyms = await upload.json('ethnonyms', await buildPlaceNames(database, 'ethnonym'));
  const routes = await upload.json('routes', await buildRoutes(database));
  const events = await upload.json('events', await buildEvents(database));
  const wars = await upload.json('wars', await buildWars(database));
  const campaigns = await upload.json('campaigns', await buildCampaigns(database));

  // One connection, because the prepared territories live in a temporary table. Tippecanoe
  // already uses every processor, so building several epochs at once would not be faster.
  let built = 0;
  const epochs = await database.connection().execute(async (connection) => {
    const periods = planEpochs(await readPeriods(connection), previous?.epochs);
    const kept = (epoch: Period) =>
      previous?.changed.some((years) => overlap(years, epoch))
        ? undefined
        : previous?.epochs.find(({ from, to }) => from === epoch.from && to === epoch.to);
    const pending = periods.filter((epoch) => !kept(epoch));
    if (pending.length) await prepareTerritories(connection, pending);
    const published: Manifest['epochs'] = [];
    for (const epoch of periods) {
      const same = kept(epoch);
      if (same) {
        published.push(same);
        continue;
      }
      built++;
      const files = await buildEpoch(connection, epoch);
      published.push({
        ...epoch,
        files: files
          ? {
              tiles: await upload.tiles('territories', files.tiles),
              index: await upload.json('territories', files.index),
            }
          : null,
      });
    }
    return published;
  });

  const sources = await database
    .selectFrom('source')
    .select(['title', 'url', 'license', 'attribution'])
    // The ones of the changes are on the card of what they change.
    .where('change_id', 'is', null)
    .orderBy('code')
    .execute();
  await upload.manifest({
    ...{ base, cities, sites, disputes, toponyms, ethnonyms, routes, events, wars, campaigns },
    ...{ epochs, sources },
  });
  return { epochs: built, bytes: upload.bytes, heaviestTile: upload.heaviestTile };
}

/** Uploads each file with a name that comes from its content. */
class Upload {
  readonly #storage: Storage;
  bytes = 0;
  heaviestTile = 0;

  constructor(storage: Storage) {
    this.#storage = storage;
  }

  async tiles(folder: string, tiles: Buffer): Promise<string> {
    const size = await heaviestTile(tiles);
    if (size > MAX_TILE_BYTES) {
      throw new Error(
        `A tile of ${folder} weighs ${size} bytes, over the limit of ${MAX_TILE_BYTES}`,
      );
    }
    this.heaviestTile = Math.max(this.heaviestTile, size);
    return this.#put(folder, 'pmtiles', tiles);
  }

  json(folder: string, data: unknown): Promise<string> {
    return this.#put(folder, 'json', JSON.stringify(data));
  }

  manifest(manifest: Manifest): Promise<void> {
    const options = { type: 'application/json', immutable: false };
    return this.#storage.put('manifest.json', JSON.stringify(manifest), options);
  }

  async #put(folder: string, extension: 'pmtiles' | 'json', data: Buffer | string) {
    const hash = createHash('sha256').update(data).digest('hex').slice(0, 16);
    const path = `${folder}/${hash}.${extension}`;
    const type = extension === 'json' ? 'application/json' : 'application/vnd.pmtiles';
    await this.#storage.put(path, data, { type, immutable: true });
    this.bytes += data.length;
    return path;
  }
}
