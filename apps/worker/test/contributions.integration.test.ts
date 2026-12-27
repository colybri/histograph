import { createDatabase, type Database, migrate } from '@histograph/db';
import { startPostgis } from '@histograph/db/testing';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import {
  type Contribution,
  type ContributionsFile,
  importContributions,
} from '../src/import/contributions.ts';
import { importCliopatria } from '../src/import/import-cliopatria.ts';
import { importSpanishNames } from '../src/import/names.ts';
import { sourceFile } from './source-file.ts';

const source = (code: string) => ({
  ...{ code, title: code, version: '1', url: 'https://example.com' },
  ...{ license: 'CC0', attribution: code },
});
// All that is south of the equator.
const ocean = Buffer.from(
  '{"features":[{"geometry":{"type":"Polygon","coordinates":[[[-20,-20],[40,-20],[40,0],[-20,0],[-20,-20]]]}}]}',
);
const state = (slug: string, changes: Partial<Contribution>): Contribution => ({
  ...{ slug, es: slug, en: slug, wikidata: 'Q1', article: `About ${slug}`, versions: [] },
  ...changes,
});
const file = (...states: Contribution[]): ContributionsFile => ({
  sources: { texts: source('texts'), places: source('places') },
  places: {
    Q10: { name: 'Port', point: [15, 0] },
    Q11: { name: 'Town', point: [15, 5] },
    Q12: { name: 'Capital', point: [5, 5] },
  },
  states,
});
const port = state('port', {
  versions: [{ from: -99, to: 200, shape: 'area', km: 100, places: ['Q10'] }],
});
const rival = state('rival', {
  over: ['empire'],
  versions: [{ from: 51, to: 100, shape: 'route', km: 50, places: ['Q12', 'Q11'] }],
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

beforeEach(async () => {
  const states = sourceFile([
    { name: 'Empire', from: 1, to: 200, box: [0, 0, 10, 10] },
    { name: 'Neighbour', from: 1, to: 200, box: [15, 0, 20, 10] },
  ]);
  const rules = { groups: [], namesakes: [] };
  await importCliopatria(database, source('borders'), rules, [], states);
});

const load = (...states: Contribution[]) => importContributions(database, file(...states), ocean);
const drawn = async (slug: string) => {
  const { rows } = await sql<{ row: string }>`
    SELECT concat_ws(' ', extract(year FROM lower(valid)), extract(year FROM upper(valid) - 1),
      (SELECT string_agg(locator, '; ' ORDER BY locator) FROM citation WHERE territory_version_id = t.id)
    ) AS row
    FROM map_territory t JOIN entity e ON e.id = t.entity_id WHERE slug = ${slug} ORDER BY valid
  `.execute(database);
  return rows.map(({ row }) => row);
};

it('draws a state around its places, without the sea nor its neighbours', async () => {
  await load(port);
  expect(await drawn('port')).toEqual(['-100 200 About port; Port (Q10)']);
  const { rows } = await sql<{ area: number; west: boolean; other: boolean; sea: boolean }>`
    SELECT area_km2 AS area, ST_Contains(geom, ST_Point(14.5, 0.5, 4326)) AS west,
      ST_Contains(geom, ST_Point(15.5, 0.5, 4326)) AS other,
      ST_Contains(geom, ST_Point(14.5, -0.5, 4326)) AS sea
    FROM map_territory t JOIN entity e ON e.id = t.entity_id WHERE slug = 'port'
  `.execute(database);
  expect(rows[0]).toMatchObject({ west: true, other: false, sea: false });
  // A quarter of a circle of 100 km.
  expect(rows[0]?.area).toBeGreaterThan(7500);
  expect(rows[0]?.area).toBeLessThan(8000);
});

it('replaces a state of the main source while it lasts, and gives it back', async () => {
  await load(rival);
  await load(rival);
  const locator = await drawn('empire');
  expect(locator.map((row) => row.split(' ').slice(0, 2))).toEqual([
    ['1', '50'],
    ['101', '200'],
  ]);
  // The pieces keep their citation.
  expect(locator.every((row) => row.split(' ').length > 2)).toBe(true);
  expect(await drawn('rival')).toEqual(['51 100 About rival; Capital (Q12), Town (Q11)']);

  await load();
  expect(await drawn('rival')).toEqual([]);
  const { rows } = await sql<{ years: string }>`
    SELECT range_agg(valid)::text AS years FROM map_territory t
    JOIN entity e ON e.id = t.entity_id WHERE slug = 'empire'
  `.execute(database);
  expect(rows[0]?.years).toBe('{[0001-01-01,0201-01-01)}');
});

it('adds years to a state that is already on the map', async () => {
  const earlier = { from: -99, to: 0, shape: 'area' as const, km: 50, places: ['Q12'] };
  await load(state('empire', { versions: [earlier] }));
  expect((await drawn('empire')).map((row) => row.split(' ')[0])).toEqual(['-100', '1']);
  await load();
  expect(await drawn('empire')).toHaveLength(1);
});

it('rejects a state without land of its own, and a place that is missing', async () => {
  const inside = { from: 1, to: 9, shape: 'area' as const, km: 50, places: ['Q12'] };
  await expect(load(state('ghost', { versions: [inside] }))).rejects.toThrow('hold all of it');
  await expect(
    load(state('ghost', { versions: [{ ...inside, places: ['Q99'] }] })),
  ).rejects.toThrow('there is no place Q99');
});

it('keeps its names when the ones of the main source are translated', async () => {
  await load({ ...port, es: 'Puerto' });
  const names = { source: source('names'), wikidata: { Empire: 'Imperio' }, project: {} };
  expect(await importSpanishNames(database, names)).toEqual(['Neighbour']);
  const { rows } = await sql<{ name: string }>`
    SELECT name FROM entity_name WHERE lang = 'es' ORDER BY name
  `.execute(database);
  expect(rows.map(({ name }) => name)).toEqual(['Imperio', 'Puerto']);
});
