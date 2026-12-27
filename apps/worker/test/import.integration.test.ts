import { createDatabase, type Database, migrate } from '@histograph/db';
import { startPostgis } from '@histograph/db/testing';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { importCliopatria } from '../src/import/import-cliopatria.ts';
import { importSpanishNames } from '../src/import/names.ts';
import type { ReferenceCase } from '../src/import/quality.ts';
import { planEpochs } from '../src/tiles/epochs.ts';
import { readPeriods } from '../src/tiles/territories.ts';
import { sourceFile } from './source-file.ts';

const source = {
  code: 'test',
  title: 'Test',
  version: '1',
  url: 'https://example.com',
  license: 'CC0',
  attribution: 'Test',
};
const rules = { groups: [], namesakes: [] };

// An empire with two members, and a neighbour.
const records: Parameters<typeof sourceFile>[0] = [
  { name: '(Empire)', from: -27, to: 100, components: 'Empire;Province', box: [0, 0, 20, 10] },
  { name: 'Empire', from: -27, to: 0, box: [0, 0, 10, 10] },
  { name: 'Empire', from: 1, to: 100, box: [0, 0, 10, 10] },
  { name: 'Province', from: -27, to: 100, box: [10, 0, 20, 10] },
  { name: 'Neighbour', from: 50, to: 150, box: [20, 0, 30, 10] },
];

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

const run = (file = sourceFile(records), cases: ReferenceCase[] = []) =>
  importCliopatria(database, source, rules, cases, file);
const drawn = () =>
  database
    .selectFrom('map_territory as t')
    .innerJoin('entity as e', 'e.id', 't.entity_id')
    .leftJoin('entity as realm', 'realm.id', 't.realm_id')
    .select(['e.id', 'e.slug', 'e.hue', 'realm.slug as realm', 't.valid', 't.composed'])
    .orderBy('t.valid')
    .orderBy('e.slug')
    .execute();

beforeEach(() => run());

it('imports the territories, each with its realm', async () => {
  const rows = await drawn();
  expect(rows).toMatchObject([
    { slug: 'empire-proper', realm: 'empire', valid: '["0027-01-01 BC",0001-01-01)' },
    { slug: 'empire', realm: null, composed: true, valid: '["0027-01-01 BC",0101-01-01)' },
    { slug: 'province', realm: 'empire', valid: '["0027-01-01 BC",0101-01-01)' },
    { slug: 'empire-proper', realm: 'empire', valid: '[0001-01-01,0101-01-01)' },
    { slug: 'neighbour', realm: null, valid: '[0050-01-01,0151-01-01)' },
  ]);
  const hue = (slug: string) => rows.find((row) => row.slug === slug)?.hue;
  expect(hue('empire')).not.toBe(hue('neighbour'));
});

it('can be repeated, and forgets what the source no longer has', async () => {
  const before = await drawn();
  await run();
  expect(await drawn()).toEqual(before);

  await run(sourceFile(records.slice(0, 4)));
  expect((await drawn()).map(({ slug }) => slug)).not.toContain('neighbour');
  expect(await database.selectFrom('entity').select('slug').execute()).toHaveLength(3);
  expect(await database.selectFrom('import_batch').select('id').execute()).toHaveLength(1);
});

it('cites the source of everything', async () => {
  const citations = await database.selectFrom('citation').select('locator').execute();
  // Five territories and the relation of each member with its empire.
  expect(citations).toHaveLength(7);
  expect(citations).toContainEqual({ locator: 'Empire, -27 to 0' });
});

it('changes nothing when a reference case fails', async () => {
  const before = await drawn();
  const elsewhere = sourceFile([{ name: 'Empire', from: 1, to: 100, box: [50, 0, 60, 10] }]);
  const cases: ReferenceCase[] = [{ place: 'Capital', point: [5, 5], year: 50, entity: 'empire' }];
  await expect(run(elsewhere, cases)).rejects.toThrow(
    'Capital should be in empire in the year 50, not in nothing',
  );
  expect(await drawn()).toEqual(before);
});

it('rejects a state with two territories at once', async () => {
  const overlapping = [...records, { name: 'Neighbour', from: 100, to: 200 }];
  await expect(run(sourceFile(overlapping))).rejects.toThrow('territory_no_overlap');
});

it('splits the timeline into epochs up to the last year with data', async () => {
  const epochs = planEpochs(await readPeriods(database));
  expect(epochs[0]?.from).toBe(-3999);
  expect(epochs.at(-1)?.to).toBe(150);
});

it('names the states in Spanish, also after importing again', async () => {
  const names = {
    source: { ...source, code: 'names' },
    wikidata: { Empire: 'Imperio de Wikidata', Province: 'Provincia', Gone: 'Desaparecido' },
    project: { Empire: 'Imperio' },
  };
  await importSpanishNames(database, names);
  await run();
  expect(await importSpanishNames(database, names)).toEqual(['Neighbour']);

  const rows = await database
    .selectFrom('entity_name as n')
    .innerJoin('entity as e', 'e.id', 'n.entity_id')
    .select(['e.slug', 'n.name'])
    .where('n.lang', '=', 'es')
    .orderBy('e.slug')
    .execute();
  expect(rows).toEqual([
    { slug: 'empire', name: 'Imperio' },
    { slug: 'empire-proper', name: 'Imperio' },
    { slug: 'province', name: 'Provincia' },
  ]);
});
