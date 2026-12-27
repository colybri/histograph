import type { Database } from '@histograph/db';
import type { FastifyPluginAsync } from 'fastify';
import { GraphQLError } from 'graphql';
import type { Auth } from './auth.ts';
import type { Format } from './batch-file.ts';
import { readBatches, receiveBatch } from './batches.ts';
import { requireRole } from './members.ts';
import { requireProgram } from './proposals.ts';

const FORMATS: Record<string, Format> = {
  'text/csv': 'csv',
  'application/geo+json': 'geojson',
  'application/json': 'geojson',
};
const MAX_BYTES = 20 * 1024 * 1024;

/** Files go through plain HTTP, and GraphQL tells later what has happened with them. */
export const batchRoutes: FastifyPluginAsync<{ database: Database; auth: Auth }> = async (
  app,
  { database, auth },
) => {
  /** One at a time. What arrives while it reads is read in the same round, or in the next one. */
  let reading = Promise.resolve();
  const read = () => {
    reading = reading
      .then(() => readBatches(database))
      .catch((error) => app.log.error(error, 'The batches cannot be read'));
  };
  // What was left half way when the API stopped.
  app.addHook('onReady', async () => read());
  app.addHook('onClose', () => reading);

  app.removeAllContentTypeParsers();
  app.addContentTypeParser(
    Object.keys(FORMATS),
    { parseAs: 'buffer', bodyLimit: MAX_BYTES },
    (_request, body, done) => done(null, body),
  );
  app.post<{ Querystring: { name?: string } }>(
    '/batches',
    { bodyLimit: MAX_BYTES },
    async (request, reply) => {
      const { program, headers, query, body } = request;
      try {
        const member = program
          ? requireProgram(program).member
          : requireRole(await auth.viewer(request), 'editor');
        const type = headers['content-type']?.split(';')[0]?.trim().toLowerCase() ?? '';
        const format = FORMATS[type];
        if (!format || !Buffer.isBuffer(body)) {
          return reply.code(415).send({ code: 'BAD_INPUT', message: 'Send a CSV or a GeoJSON' });
        }
        const sent = headers['idempotency-key'];
        const id = await receiveBatch(database, member, program, {
          ...{ format, content: body, name: String(query.name ?? '') },
          idempotencyKey: typeof sent === 'string' ? sent : null,
        });
        read();
        return reply.code(202).send({ id });
      } catch (error) {
        if (!(error instanceof GraphQLError)) throw error;
        const { code } = error.extensions;
        return reply.code(code === 'FORBIDDEN' ? 403 : 400).send({ code, message: error.message });
      }
    },
  );
};
