import { checkDatabase, type Database } from '@histograph/db';
import Fastify, { type FastifyInstance } from 'fastify';
import { GraphQLError, type GraphQLSchema } from 'graphql';
import mercurius from 'mercurius';
import { type Program, readApiKey } from './api-keys.ts';
import { type Auth, authRoutes } from './auth.ts';
import { batchRoutes } from './batch-routes.ts';
import type { Context } from './builder.ts';
import { createLoaders } from './entities.ts';
import { type PersistedQueries, persistedQueryRoutes } from './persisted-queries.ts';
import { schema as publishedSchema } from './schema.ts';

declare module 'fastify' {
  interface FastifyRequest {
    program: Program | null;
  }
}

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

  const context = (
    viewer: Context['viewer'] = null,
    program: Context['program'] = null,
  ): Context => ({
    version,
    database,
    loaders: createLoaders(database),
    auth,
    viewer,
    program,
  });
  // Before GraphQL, so that a key that does not work is never taken for a visitor.
  app.decorateRequest('program', null);
  app.addHook('preHandler', async (request, reply) => {
    try {
      request.program = await readApiKey(database, request.headers.authorization);
    } catch (error) {
      if (!(error instanceof GraphQLError)) throw error;
      return reply.code(401).send({ data: null, errors: [error] });
    }
  });
  await app.register(mercurius, {
    schema,
    context: async (request) => {
      const { program } = request;
      return context(program ? null : await auth.viewer(request), program);
    },
    // Stops an enormous document while reading it, before the limits in the schema apply.
    graphql: { parseOptions: { maxTokens: 2000 } },
  });
  await app.register(persistedQueryRoutes, { queries: persistedQueries, context });
  await app.register(authRoutes, { auth });
  await app.register(batchRoutes, { database, auth });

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
