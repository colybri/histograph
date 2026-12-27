import persistedQueries from '@histograph/contracts/persisted-queries.json' with { type: 'json' };
import { createDatabase, type Database } from '@histograph/db';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { buildApp } from '../src/app.ts';
import { testAuth } from './panel.ts';

let app: FastifyInstance;
let database: Database;

beforeAll(async () => {
  // Nothing listens here, which is what these tests need.
  database = createDatabase('postgres://nobody@127.0.0.1:1/none');
  app = await buildApp({ database, auth: testAuth(database), version: 'abc123', persistedQueries });
});

afterAll(async () => {
  await app.close();
  await database.destroy();
});

it('answers GraphQL queries', async () => {
  const response = await app.inject({
    method: 'POST',
    url: '/graphql',
    payload: { query: '{ version }' },
  });
  expect(response.json()).toEqual({ data: { version: 'abc123' } });
});

it('stays alive but not ready without a database', async () => {
  expect((await app.inject('/healthz')).statusCode).toBe(200);
  expect((await app.inject('/readyz')).statusCode).toBe(503);
});
