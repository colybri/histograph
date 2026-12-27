import { checkDatabase, type Database } from '@histograph/db';
import Fastify, { type FastifyInstance } from 'fastify';
import type { GraphQLSchema } from 'graphql';
import mercurius from 'mercurius';
import type { Context } from './builder.ts';
import { createLoaders } from './entities.ts';
import { type PersistedQueries, persistedQueryRoutes } from './persisted-queries.ts';
import { schema as publishedSchema } from './schema.ts';

export interface AppOptions {
  database: Database;
  version: string;
  persistedQueries: PersistedQueries;
  /** The tests of the limits use another schema, with lists that can nest without end. */
  schema?: GraphQLSchema;
  logger?: boolean;
}

export async function buildApp({
  database,
  version,
  persistedQueries,
  schema = publishedSchema,
  logger = false,
}: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({ logger });

  const context = (): Context => ({ version, database, loaders: createLoaders(database) });
  await app.register(mercurius, {
    schema,
    context,
    // Stops an enormous document while reading it, before the limits in the schema apply.
    graphql: { parseOptions: { maxTokens: 2000 } },
  });
  await app.register(persistedQueryRoutes, { queries: persistedQueries, context });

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
