import { fromPostgresYear, toHistoricalYear } from '@histograph/domain';
import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { sql } from 'kysely';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { writePage } from '../docs/model.ts';
import { checkDatabase, createDatabase, type Database, migrate } from '../src/index.ts';
import { startPostgis } from './postgis.ts';

let container: StartedPostgreSqlContainer;
let database: Database;

beforeAll(async () => {
  container = await startPostgis();
  database = createDatabase(container.getConnectionUri());
});

afterAll(async () => {
  await database?.destroy();
  await container?.stop();
});

it('applies each migration once', async () => {
  expect(await migrate(database)).toContain('0001_extensions');
  expect(await migrate(database)).toEqual([]);
});

it('has PostGIS', async () => {
  await expect(checkDatabase(database)).resolves.toBeUndefined();
});

it('returns years that the domain converts correctly', async () => {
  const { rows } = await sql<{ year: number }>`
    SELECT extract(year FROM day)::int AS year
    FROM unnest(ARRAY['4000-01-01 BC', '0001-12-31 BC', '0001-01-01']::date[]) AS day
  `.execute(database);
  expect(rows.map(({ year }) => toHistoricalYear(fromPostgresYear(year)))).toEqual([
    { era: 'BC', year: 4000 },
    { era: 'BC', year: 1 },
    { era: 'AD', year: 1 },
  ]);
});

it('fails when the database is unreachable', async () => {
  const unreachable = createDatabase('postgres://nobody@127.0.0.1:1/none');
  await expect(checkDatabase(unreachable)).rejects.toThrow();
  await unreachable.destroy();
});

// To write it again: pnpm docs:model
it('has the page of the data model up to date', async () => {
  await expect(await writePage(database)).toMatchFileSnapshot(
    '../../../docs/architecture/data-model.html',
  );
});
