import { createDatabase, type Database, migrate } from '@histograph/db';
import { startPostgis } from '@histograph/db/testing';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { importCliopatria } from '../src/import/import-cliopatria.ts';
import { checkPrecision } from '../src/import/precision.ts';
import { sourceFile } from './source-file.ts';

const source = (code: string) => ({
  ...{ code, title: code, version: '1', url: 'https://example.com' },
  ...{ license: 'CC0', attribution: code },
});
const file = (geometry: unknown) => Buffer.from(JSON.stringify({ features: [{ geometry }] }));
// The border of today runs along x = 10, and the sea is to the east of x = 20.
const borders = file({
  type: 'LineString',
  coordinates: [
    [10, 0],
    [10, 10],
    [0, 10],
    [0, 0],
    [10, 0],
  ],
});
const water = file({
  type: 'Polygon',
  coordinates: [
    [
      [20, -10],
      [40, -10],
      [40, 20],
      [20, 20],
      [20, -10],
    ],
  ],
});

let container: Awaited<ReturnType<typeof startPostgis>>;
let database: Database;

beforeAll(async () => {
  container = await startPostgis();
  database = createDatabase(container.getConnectionUri());
  await migrate(database);
});

afterAll(async () => {
  await database?.destroy();
  await container?.stop();
});

it('tells apart the borders that match the ones of today', async () => {
  const states = sourceFile([
    { name: 'Ancient', from: 1, to: 200, box: [0, 0, 10, 10] },
    { name: 'Exact', from: 1900, to: 2000, box: [0.05, 0, 10.05, 10] },
    { name: 'Loose', from: 1900, to: 2000, box: [12, 0, 16, 10] },
    { name: 'Island', from: 1900, to: 2000, box: [25, 0, 30, 10] },
  ]);
  const rules = { groups: [], namesakes: [] };
  await importCliopatria(database, source('borders'), rules, [], states);
  expect(await checkPrecision(database, source('today'), { borders, water: [water] })).toBe(1);

  const rows = await database
    .selectFrom('map_territory as t')
    .innerJoin('entity as e', 'e.id', 't.entity_id')
    .innerJoin('citation as c', 'c.territory_version_id', 't.id')
    .innerJoin('source as s', 's.id', 'c.source_id')
    .select(['e.slug', 't.border_precision', 's.code'])
    .orderBy('e.slug')
    .orderBy('s.code')
    .execute();
  expect(rows.map((row) => Object.values(row).join(' '))).toEqual([
    'ancient approximate borders',
    'exact moderate borders',
    'exact moderate today',
    'island approximate borders',
    'loose approximate borders',
  ]);
});
