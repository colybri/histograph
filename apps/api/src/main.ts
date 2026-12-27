import persistedQueries from '@histograph/contracts/persisted-queries.json' with { type: 'json' };
import { buildApp } from './app.ts';
import { connect } from './config.ts';

const { HOST = '127.0.0.1', PORT = '3000', APP_VERSION = 'development' } = process.env;

const { database, auth } = connect();
const app = await buildApp({
  database,
  auth,
  version: APP_VERSION,
  persistedQueries,
  logger: true,
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    await app.close();
    await database.destroy();
  });
}

await app.listen({ host: HOST, port: Number(PORT) });
