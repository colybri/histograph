import { PgBoss } from 'pg-boss';

/** Starts the job queue. The first jobs arrive with the data import in phase 1. */
export async function startWorker(connectionString: string): Promise<PgBoss> {
  const queue = new PgBoss(connectionString);
  queue.on('error', (error) => console.error('Job queue error', error));
  return queue.start();
}
