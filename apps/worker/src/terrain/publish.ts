import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { PMTiles } from 'pmtiles';
import mapterhorn from '../../../../data/mapterhorn.json' with { type: 'json' };
import { RemoteRanges } from '../relief/extract.ts';
import type { EventsFile } from '../tiles/events.ts';
import type { Manifest } from '../tiles/publish.ts';
import type { Storage } from '../tiles/storage.ts';
import { extractTerrain, type Ground, MAX_ZOOM, MIN_ZOOM } from './extract.ts';

/** The ground of the battles and the sieges, for their own pages. It has a fixed name. */
export interface TerrainFile {
  /** The version of the heights. With another one, all of it is prepared again. */
  version: string;
  minZoom: number;
  maxZoom: number;
  source: { title: string; url: string; license: string; attribution: string };
  /** By the point, as `placeOf` writes it. Null where the ground is flat or open sea. */
  places: Record<string, (Ground & { tiles: string }) | null>;
}

const FILE = 'terrain.json';

/** The same place has the same ground, whatever happened there. */
export const placeOf = ([longitude, latitude]: readonly [number, number]): string =>
  `${longitude},${latitude}`;

const PAUSE_MS = 5000;
/** The heights come from another place, and it could be down for a while. */
const PAUSE_AFTER_ERROR_MS = 600_000;

/**
 * Prepares the ground of what is on the map until it is told to stop. It goes apart from the
 * changes, which cannot wait for the heights to be downloaded.
 */
export async function watchTerrain(storage: Storage, signal: AbortSignal): Promise<void> {
  const archive = new PMTiles(new RemoteRanges(mapterhorn.file));
  let done = '';
  while (!signal.aborted) {
    let pause = PAUSE_MS;
    try {
      const manifest = await storage.get('manifest.json');
      const { events } = manifest ? (JSON.parse(manifest) as Manifest) : {};
      if (events && events !== done) {
        await publishTerrain(storage, events, archive, signal);
        done = events;
      }
    } catch (error) {
      if (!signal.aborted) console.error('The ground of the battles could not be prepared', error);
      pause = PAUSE_AFTER_ERROR_MS;
    }
    await setTimeout(pause, undefined, { signal }).catch(() => undefined);
  }
}

/** Adds the places that are missing, and forgets the ones where nothing happens any more. */
export async function publishTerrain(
  storage: Storage,
  eventsPath: string,
  archive: PMTiles,
  signal?: AbortSignal,
): Promise<void> {
  const [events, file] = await Promise.all([storage.get(eventsPath), storage.get(FILE)]);
  const wanted = new Map(
    (JSON.parse(events ?? '[]') as EventsFile)
      .filter(({ kind }) => kind === 'battle' || kind === 'siege')
      .map(({ point }) => [placeOf(point), point]),
  );
  const before = file ? (JSON.parse(file) as TerrainFile) : undefined;
  const version = mapterhorn.file.etag;
  const known = before?.version === version ? before.places : {};
  const places = Object.fromEntries(Object.entries(known).filter(([place]) => wanted.has(place)));
  const { title, url, license, attribution } = mapterhorn.source;
  const save = () =>
    storage.put(
      FILE,
      JSON.stringify({
        ...{ version, minZoom: MIN_ZOOM, maxZoom: MAX_ZOOM },
        ...{ source: { title, url, license, attribution }, places },
      } satisfies TerrainFile),
      { type: 'application/json', immutable: false },
    );
  if (!before || Object.keys(places).length < Object.keys(before.places).length) await save();
  for (const [place, point] of wanted) {
    if (place in places) continue;
    signal?.throwIfAborted();
    places[place] = await prepare(storage, archive, point);
    // One by one, so that each page has its ground as soon as it is ready.
    await save();
  }
}

async function prepare(
  storage: Storage,
  archive: PMTiles,
  point: readonly [number, number],
): Promise<TerrainFile['places'][string]> {
  const folder = await mkdtemp(join(tmpdir(), 'histograph-terrain-'));
  try {
    const terrain = await extractTerrain(archive, point, folder);
    if (!terrain) return null;
    const content = await readFile(terrain.path);
    const hash = createHash('sha256').update(content).digest('hex').slice(0, 16);
    const tiles = `terrain/${hash}.pmtiles`;
    await storage.put(tiles, content, { type: 'application/vnd.pmtiles', immutable: true });
    return { ...terrain.ground, tiles };
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
