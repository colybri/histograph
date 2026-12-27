import type { FastifyPluginAsync } from 'fastify';
import { getOperationAST, parse } from 'graphql';
import type { Context } from './builder.ts';
import { BAD_INPUT, TOO_EXPENSIVE } from './errors.ts';

/** Documents by their SHA-256 hash, so that editing a query changes its address. */
export type PersistedQueries = Readonly<Record<string, string>>;

/**
 * The CDN answers for 5 minutes on its own. For the next day it keeps answering while it asks
 * for a new copy, or while the API is down. Browsers always ask the CDN.
 *
 * It needs its own header: `s-maxage` would forbid the CDN from serving an expired answer.
 */
const CACHEABLE = {
  'cache-control': 'public, max-age=0, must-revalidate',
  'cdn-cache-control': 'public, max-age=300, stale-while-revalidate=86400, stale-if-error=86400',
};

interface Options {
  queries: PersistedQueries;
  context: () => Context;
}

/**
 * Known read queries at an address that a CDN can store. The answer is the same for
 * everybody: the context does not say who is asking.
 */
export const persistedQueryRoutes: FastifyPluginAsync<Options> = async (
  app,
  { queries, context },
) => {
  const known = new Map(Object.entries(queries));
  for (const [hash, document] of known) {
    if (getOperationAST(parse(document))?.operation !== 'query') {
      throw new Error(`The persisted query ${hash} must be a single read operation`);
    }
  }

  app.get<{ Params: { hash: string }; Querystring: Record<string, unknown> }>(
    '/graphql/queries/:hash',
    async (request, reply) => {
      reply.header('cache-control', 'no-store');
      // The site lives in another domain, and these answers are public.
      reply.header('access-control-allow-origin', '*');

      const document = known.get(request.params.hash);
      if (!document) return reply.code(404).send(failure('Unknown persisted query'));

      // Any other parameter would let anyone skip the cache by changing the address.
      const { variables, ...others } = request.query;
      if (Object.keys(others).length > 0) {
        return reply.code(400).send(failure('The only parameter allowed is "variables"'));
      }
      const values = parseVariables(variables);
      if (!values) return reply.code(400).send(failure('"variables" must be a JSON object'));

      const result = await app.graphql(document, context(), values);
      if (!result.errors?.length) return reply.headers(CACHEABLE).send(result);

      // A failure must look like one, or the CDN would not fall back to its stored answer.
      const rejected = result.errors.every(
        ({ extensions }) => extensions.code === TOO_EXPENSIVE || extensions.code === BAD_INPUT,
      );
      return reply.code(rejected ? 400 : 500).send(result);
    },
  );
};

const failure = (message: string) => ({ data: null, errors: [{ message }] });

function parseVariables(text: unknown): Record<string, unknown> | undefined {
  if (text === undefined) return {};
  if (typeof text !== 'string') return undefined;
  try {
    const value: unknown = JSON.parse(text);
    return value !== null && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}
