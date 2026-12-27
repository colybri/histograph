import { createDatabase, type Database, migrate } from '@histograph/db';
import { startPostgis } from '@histograph/db/testing';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { type CitiesFile, type City, citySlugs, importCities } from '../src/import/cities.ts';
import { importCliopatria } from '../src/import/import-cliopatria.ts';
import { buildCities } from '../src/tiles/cities.ts';
import { sourceFile } from './source-file.ts';

const source = (code: string) => ({
  ...{ code, title: code, version: '1', url: 'https://example.com' },
  ...{ license: 'CC0', attribution: code },
});

// An empire with two members, a neighbour that comes later, and an island far away.
const territories: Parameters<typeof sourceFile>[0] = [
  { name: '(Empire)', from: 1, to: 200, components: 'Empire;Province', box: [0, 0, 20, 10] },
  { name: 'Empire', from: 1, to: 200, box: [0, 0, 10, 10], wikidata: 'Q1' },
  { name: 'Province', from: 1, to: 100, box: [10, 0, 20, 10], wikidata: 'Q2' },
  { name: 'Neighbour', from: 101, to: 200, box: [10, 0, 20, 10], wikidata: 'Q3' },
];

const city = (id: string, en: string, point: number[], changes: Partial<City> = {}): City => ({
  ...{ id, en, es: en, point, from: -99, to: 300, since: 'founded', evidence: id, prominence: 1 },
  ...changes,
});
const file: CitiesFile = {
  sources: { wikidata: source('wikidata'), pleiades: source('pleiades') },
  cities: [
    city('Q10', 'Inland', [15, 5], {
      names: [{ en: 'Old', es: 'Antigua', from: 1, to: 50 }],
      since: 'occupied',
      evidence: '1234',
    }),
    city('Q11', 'Port', [5, -0.1]),
    city('Q12', 'Island', [5, -5]),
  ],
  capitals: [
    { city: 'Q10', state: 'Q2' },
    { city: 'Q10', state: 'Q3', from: 150 },
  ],
  corrections: [],
};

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

const importBorders = () => {
  const rules = { groups: [], namesakes: [] };
  return importCliopatria(database, source('borders'), rules, [], sourceFile(territories));
};
beforeEach(() => importBorders());

const relations = async (type: string) => {
  const { rows } = await sql<{ row: string }>`
    SELECT concat_ws(' ', c.slug, s.slug, extract(year FROM lower(valid)), extract(year FROM upper(valid) - 1)) AS row
    FROM map_relation r JOIN entity c ON c.id = subject_id JOIN entity s ON s.id = object_id
    WHERE type = ${type} ORDER BY c.slug, valid
  `.execute(database);
  return rows.map(({ row }) => row);
};

it('puts each city in the state that has it in each year', async () => {
  const { warnings } = await importCities(database, file);
  expect(await relations('located_in')).toEqual([
    'inland-city province 1 100',
    'inland-city neighbour 101 200',
    // Out at sea, but not by much.
    'port-city empire-proper 1 200',
  ]);
  expect(warnings).toEqual(['island-city is never inside a state']);
});

it('is the capital only while it is in that state', async () => {
  await importCities(database, file);
  expect(await relations('capital_of')).toEqual([
    'inland-city province 1 100',
    'inland-city neighbour 150 200',
  ]);
});

it('gives the map one row for each name', async () => {
  await importCities(database, file);
  const rows = (await buildCities(database)).filter(([slug]) => slug === 'inland-city');
  const capital = [1, 100, 150, 200];
  expect(rows).toEqual([
    ['inland-city', 'Inland', 15, 5, -99, 0, 1, capital],
    ['inland-city', 'Antigua', 15, 5, 1, 50, 1, capital],
    ['inland-city', 'Inland', 15, 5, 51, 300, 1, capital],
  ]);
});

it('corrects the state in some years, and cites why', async () => {
  const correction = { from: 50, to: 150, source: source('atlas'), locator: 'p. 7' };
  await importCities(database, {
    ...file,
    corrections: [{ city: 'Q10', state: 'empire-proper', ...correction }],
  });
  expect(await relations('located_in')).toEqual([
    'inland-city province 1 49',
    'inland-city empire-proper 50 150',
    'inland-city neighbour 151 200',
    'port-city empire-proper 1 200',
  ]);
  const cited = await database
    .selectFrom('citation as c')
    .innerJoin('source as s', 's.id', 'c.source_id')
    .innerJoin('entity_relation as r', 'r.id', 'c.entity_relation_id')
    .select(['s.code', 'c.locator'])
    .where('r.type', '=', 'located_in')
    .orderBy('s.code')
    .execute();
  // The whole relations stay under the correction.
  expect(cited).toHaveLength(4);
  expect(cited[0]).toEqual({ code: 'atlas', locator: 'p. 7' });

  await expect(
    importCities(database, {
      ...file,
      corrections: [{ city: 'Q10', state: 'nowhere', ...correction }],
    }),
  ).rejects.toThrow('There is no state "nowhere"');
});

it('can be repeated, also after the borders change', async () => {
  await importCities(database, file);
  const before = [await relations('located_in'), await relations('capital_of')];
  await importBorders();
  await importCities(database, file);
  expect([await relations('located_in'), await relations('capital_of')]).toEqual(before);
  const { rows } = await sql<{ uncited: number }>`
    SELECT count(*)::int AS uncited FROM entity_relation r
    WHERE NOT EXISTS (SELECT FROM citation WHERE entity_relation_id = r.id)
  `.execute(database);
  expect(rows[0]?.uncited).toBe(0);
  expect(await database.selectFrom('import_batch').select('id').execute()).toHaveLength(2);
});

it('gives the plain address to the best known city of each name', () => {
  const cities = [
    { id: 'Q1', en: 'Córdoba', prominence: 1 },
    { id: 'Q2', en: 'Córdoba', prominence: 2 },
  ];
  expect(citySlugs(cities)).toEqual(['cordoba-city-q1', 'cordoba-city']);
});
