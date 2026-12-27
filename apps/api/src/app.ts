import { checkDatabase, type Database } from '@histograph/db';
import Fastify, { type FastifyInstance } from 'fastify';
import type { GraphQLSchema } from 'graphql';
import mercurius from 'mercurius';
import { type Auth, authRoutes } from './auth.ts';
import type { Context } from './builder.ts';
import { createLoaders } from './entities.ts';
import { type PersistedQueries, persistedQueryRoutes } from './persisted-queries.ts';
import { schema as publishedSchema } from './schema.ts';

export interface AppOptions {
  database: Database;
  auth: Auth;
  version: string;
  persistedQueries: PersistedQueries;
  /** The tests of the limits use another schema, with lists that can nest without end. */
  schema?: GraphQLSchema;
  logger?: boolean;
}

export async function buildApp({
  database,
  auth,
  version,
  persistedQueries,
  schema = publishedSchema,
  logger = false,
}: AppOptions): Promise<FastifyInstance> {
  // The borders of a state can take more than the usual limit of 1 MB.
  const app = Fastify({ logger, bodyLimit: 4 * 1024 * 1024 });

  const context = (viewer: Context['viewer'] = null): Context => ({
    version,
    database,
    loaders: createLoaders(database),
    auth,
    viewer,
  });
  await app.register(mercurius, {
    schema,
    context: async (request) => context(await auth.viewer(request)),
    // Stops an enormous document while reading it, before the limits in the schema apply.
    graphql: { parseOptions: { maxTokens: 2000 } },
  });
  await app.register(persistedQueryRoutes, { queries: persistedQueries, context });
  await app.register(authRoutes, { auth });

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
