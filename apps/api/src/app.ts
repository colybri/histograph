import { checkDatabase, type Database } from '@histograph/db';
import Fastify, { type FastifyInstance } from 'fastify';
import mercurius from 'mercurius';
import { type Context, schema } from './schema.ts';

export interface AppOptions {
  database: Database;
  version: string;
  logger?: boolean;
}

export async function buildApp({
  database,
  version,
  logger = false,
}: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({ logger });

  await app.register(mercurius, { schema, context: (): Context => ({ version }) });

  // Alive: the process answers. Ready: it can also reach the database.
  app.get('/healthz', async () => ({ status: 'ok' }));
  app.get('/readyz', async (request, reply) => {
    try {
      await checkDatabase(database);
      return { status: 'ok' };
    } catch (error) {
      request.log.error(error, 'The database is not available');
      return reply.code(503).send({ status: 'unavailable' });
    }
  });

  return app;
}
