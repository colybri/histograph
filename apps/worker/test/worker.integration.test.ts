import { startPostgis } from '@histograph/db/testing';
import type { PgBoss } from 'pg-boss';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { startWorker } from '../src/worker.ts';

let container: Awaited<ReturnType<typeof startPostgis>>;
let queue: PgBoss;

beforeAll(async () => {
  container = await startPostgis();
  queue = await startWorker(container.getConnectionUri());
});

afterAll(async () => {
  await queue?.stop();
  await container?.stop();
});

it('delivers a job', async () => {
  await queue.createQueue('example');
  await queue.send('example', { epoch: 1 });
  const [job] = await queue.fetch('example');
  expect(job?.data).toEqual({ epoch: 1 });
});
