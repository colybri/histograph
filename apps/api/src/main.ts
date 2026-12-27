import persistedQueries from '@histograph/contracts/persisted-queries.json' with { type: 'json' };
import { createDatabase } from '@histograph/db';
import { buildApp } from './app.ts';

const {
  DATABASE_URL,
  HOST = '127.0.0.1',
  PORT = '3000',
  APP_VERSION = 'development',
} = process.env;
if (!DATABASE_URL) throw new Error('DATABASE_URL is required');

const database = createDatabase(DATABASE_URL);
const app = await buildApp({ database, version: APP_VERSION, persistedQueries, logger: true });

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    await app.close();
    await database.destroy();
  });
}

await app.listen({ host: HOST, port: Number(PORT) });
