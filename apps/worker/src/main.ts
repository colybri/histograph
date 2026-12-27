import { startWorker } from './worker.ts';

const { DATABASE_URL } = process.env;
if (!DATABASE_URL) throw new Error('DATABASE_URL is required');

const queue = await startWorker(DATABASE_URL);
console.log('Worker ready');

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  // Lets the job in progress finish.
  process.once(signal, () => queue.stop());
}
