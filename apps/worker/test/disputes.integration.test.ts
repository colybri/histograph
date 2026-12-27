import { createDatabase, type Database, migrate } from '@histograph/db';
import { startPostgis } from '@histograph/db/testing';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { type Dispute, importDisputes } from '../src/import/disputes.ts';
import { importCliopatria } from '../src/import/import-cliopatria.ts';
import { buildDisputes } from '../src/tiles/disputes.ts';
import { sourceFile } from './source-file.ts';

const source = (code: string) => ({
  ...{ code, title: code, version: '1', url: 'https://example.com' },
  ...{ license: 'CC0', attribution: code },
});
const square = (x: number, side: number) => ({
  type: 'Polygon',
  coordinates: [
    [
      [x, 0],
      [x + side, 0],
      [x + side, side],
      [x, side],
      [x, 0],
    ],
  ],
});
const shapes = Buffer.from(
  JSON.stringify({
    features: [
      { properties: { BRK_A3: 'A1' }, geometry: square(0, 1) },
      { properties: { BRK_A3: 'A2' }, geometry: square(1, 1) },
      { properties: { BRK_A3: 'A3' }, geometry: square(10, 5) },
    ],
  }),
);
const valley: Dispute = {
  ...{ slug: 'valley', es: 'Valle', en: 'Valley', areas: ['A1', 'A2'], from: 150 },
  reference: 'https://example.com/valley',
  parties: [
    { role: 'controls', name: 'Imperio', state: 'empire', to: 160 },
    { role: 'claims', name: 'Rebeldes' },
  ],
};
const plain: Dispute = { ...valley, slug: 'plain', es: 'Llano', areas: ['A3'], to: 170 };

let container: Awaited<ReturnType<typeof startPostgis>>;
let database: Database;

beforeAll(async () => {
  container = await startPostgis();
  database = createDatabase(container.getConnectionUri());
  await migrate(database);
  const borders = sourceFile([{ name: 'Empire', from: 1, to: 200, box: [0, 0, 10, 10] }]);
  await importCliopatria(database, source('borders'), { groups: [], namesakes: [] }, [], borders);
});

afterAll(async () => {
  await database?.destroy();
  await container?.stop();
});

const load = (...disputes: Dispute[]) =>
  importDisputes(database, source('shapes'), shapes, disputes);

it('publishes the disputes with their parties, the large ones first', async () => {
  // Twice, because importing again replaces them.
  await load(valley, plain);
  await load(valley, plain);
  const { features } = await buildDisputes(database);
  expect(features.map(({ properties }) => properties.slug)).toEqual(['plain', 'valley']);
  expect(features[1]).toMatchObject({
    id: 1,
    geometry: { type: 'MultiPolygon' },
    properties: {
      ...{ name: 'Valle', from: 150, to: 200, reference: 'https://example.com/valley' },
      parties: [
        { role: 'controls', name: 'Imperio', state: 'empire', from: 150, to: 160 },
        { role: 'claims', name: 'Rebeldes', state: null, from: 150, to: 200 },
      ],
    },
  });
  // Its two areas are one shape.
  expect(features[1]?.geometry.coordinates).toHaveLength(1);
  const citations = await database.selectFrom('citation').select('locator').execute();
  expect(citations.map(({ locator }) => locator)).toContain('A1, A2');
});

it('rejects a state or an area that do not exist, and keeps what there was', async () => {
  await load(valley);
  const parties = [{ role: 'claims' as const, name: 'Nadie', state: 'nobody' }];
  await expect(load({ ...plain, parties })).rejects.toThrow('there is no state nobody');
  await expect(load({ ...plain, areas: ['A9'] })).rejects.toThrow('has no area A9');
  const { features } = await buildDisputes(database);
  expect(features.map(({ properties }) => properties.slug)).toEqual(['valley']);
});
