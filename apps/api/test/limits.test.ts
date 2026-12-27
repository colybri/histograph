import { createHash } from 'node:crypto';
import persistedQueries from '@histograph/contracts/persisted-queries.json' with { type: 'json' };
import { createDatabase, type Database } from '@histograph/db';
import SchemaBuilder from '@pothos/core';
import ComplexityPlugin from '@pothos/plugin-complexity';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { buildApp } from '../src/app.ts';
import { complexity } from '../src/builder.ts';
import { testAuth } from './panel.ts';

const hash = (document: string) => createHash('sha256').update(document).digest('hex');

// States with neighbours, which are states too: the shape that makes a query explode.
let resolved = 0;
const builder = new SchemaBuilder<{ Objects: { State: { id: number } } }>({
  plugins: [ComplexityPlugin],
  complexity,
});
const states = (first: number) => Array.from({ length: first }, (_, id) => ({ id }));
const State = builder.objectRef<{ id: number }>('State');
State.implement({
  fields: (t) => ({
    id: t.exposeInt('id'),
    neighbours: t.field({
      type: [State],
      args: { first: t.arg.int({ required: true }) },
      complexity: ({ first }) => ({ field: 1, multiplier: first }),
      resolve: (_state, { first }) => {
        resolved += 1;
        return states(first);
      },
    }),
  }),
});
builder.queryType({
  fields: (t) => ({
    states: t.field({
      type: [State],
      args: { first: t.arg.int({ required: true }) },
      complexity: ({ first }) => ({ field: 1, multiplier: first }),
      resolve: (_root, { first }) => {
        resolved += 1;
        return states(first);
      },
    }),
    broken: t.string({
      resolve: () => {
        throw new Error('broken');
      },
    }),
  }),
});

const STATES = 'query States($first: Int!) { states(first: $first) { id } }';
const NEIGHBOURS =
  'query Neighbours($first: Int!) { states(first: $first) { neighbours(first: $first) { id } } }';
const BROKEN = '{ broken }';

let app: FastifyInstance;
let database: Database;

beforeAll(async () => {
  database = createDatabase('postgres://nobody@127.0.0.1:1/none');
  app = await buildApp({
    database,
    auth: testAuth(database),
    version: 'abc123',
    schema: builder.toSchema(),
    persistedQueries: Object.fromEntries(
      [STATES, NEIGHBOURS, BROKEN].map((document) => [hash(document), document]),
    ),
  });
});

beforeEach(() => {
  resolved = 0;
});

afterAll(async () => {
  await app.close();
  await database.destroy();
});

const get = (document: string, query: Record<string, string> = {}) =>
  app.inject({ url: `/graphql/queries/${hash(document)}`, query });
const post = (query: string, variables = {}) =>
  app.inject({ method: 'POST', url: '/graphql', payload: { query, variables } });

it('lets the CDN store the answer to a persisted query', async () => {
  const response = await get(STATES, { variables: '{"first":2}' });
  expect(response.json()).toEqual({ data: { states: [{ id: 0 }, { id: 1 }] } });
  expect(response.headers['cdn-cache-control']).toMatch('max-age=300');
  // It would stop the CDN from answering while the API is down.
  expect(response.headers['cache-control']).not.toMatch('s-maxage');
  expect(response.headers['set-cookie']).toBeUndefined();
});

it.each([
  ['an unknown query', () => app.inject('/graphql/queries/unknown'), 404],
  ['another parameter', () => get(STATES, { variables: '{"first":2}', x: '1' }), 400],
  ['variables that are not JSON', () => get(STATES, { variables: '{' }), 400],
  ['a variable of the wrong type', () => get(STATES, { variables: '{"first":"two"}' }), 400],
  ['a query that fails', () => get(BROKEN), 500],
  ['a query over the limit', () => get(NEIGHBOURS, { variables: '{"first":100}' }), 400],
])('never lets the CDN store %s', async (_case, request, status) => {
  const response = await request();
  expect(response.statusCode).toBe(status);
  expect(response.headers['cache-control']).toBe('no-store');
  expect(response.headers['cdn-cache-control']).toBeUndefined();
});

it('rejects a query that is too expensive before doing any work', async () => {
  // The same document passes or not depending on its variables, also once it is cached.
  expect((await post(NEIGHBOURS, { first: 10 })).json().errors).toBeUndefined();
  resolved = 0;
  const { data, errors } = (await post(NEIGHBOURS, { first: 100 })).json();
  expect(errors[0].message).toMatch('its complexity is');
  expect(data.states).toBeNull();
  expect(resolved).toBe(0);
});

it('rejects a query that is too deep, too broad or too long', async () => {
  const deep = `{ states(first: 1) ${'{ neighbours(first: 1) '.repeat(10)}{ id }${' }'.repeat(10)} }`;
  const aliases = (count: number) =>
    `{ states(first: 1) { ${Array.from({ length: count }, (_, i) => `a${i}: id`).join(' ')} } }`;
  expect((await post(deep)).json().errors[0].message).toMatch('its depth is');
  expect((await post(aliases(300))).json().errors[0].message).toMatch('its breadth is');
  expect((await post(aliases(3000))).json().errors[0].message).toMatch('tokens');
  expect(resolved).toBe(0);
});

it('publishes each persisted query under its own hash', () => {
  for (const [key, document] of Object.entries(persistedQueries)) expect(key).toBe(hash(document));
});
