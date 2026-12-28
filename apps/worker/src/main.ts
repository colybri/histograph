import { createDatabase } from '@histograph/db';
import { watchChanges } from './changes/watch.ts';
import { required } from './environment.ts';
import { watchTerrain } from './terrain/publish.ts';
import { storageFromEnvironment } from './tiles/storage.ts';
import { startWorker } from './worker.ts';

const url = required('DATABASE_URL');
const queue = await startWorker(url);
const database = createDatabase(url);
const stop = new AbortController();
const storage = storageFromEnvironment();
const watching = [watchChanges(database, storage, stop.signal), watchTerrain(storage, stop.signal)];
console.log('Worker ready');

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  // Lets the job in progress finish.
  process.once(signal, async () => {
    stop.abort();
    await Promise.all([queue.stop(), ...watching]);
    await database.destroy();
  });
}
