import { setTimeout } from 'node:timers/promises';
import type { Database } from '@histograph/db';
import type { Storage } from '../tiles/storage.ts';
import { needsUpdate, updateMap } from './update-map.ts';

const PAUSE_MS = 3000;
const PAUSE_AFTER_ERROR_MS = 60_000;

/**
 * Looks for published changes until it is told to stop. What is published while the map is being
 * updated goes together in the next update.
 */
export async function watchChanges(
  database: Database,
  storage: Storage,
  signal: AbortSignal,
): Promise<void> {
  while (!signal.aborted) {
    let pause = PAUSE_MS;
    try {
      if (await needsUpdate(database)) {
        const start = Date.now();
        const published = await updateMap(database, storage);
        const seconds = Math.round((Date.now() - start) / 1000);
        console.log(`Map updated in ${seconds} s, with ${published?.epochs ?? 0} epochs built`);
      }
    } catch (error) {
      console.error('The map could not be updated', error);
      pause = PAUSE_AFTER_ERROR_MS;
    }
    await setTimeout(pause, undefined, { signal }).catch(() => undefined);
  }
}
