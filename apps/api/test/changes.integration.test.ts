import { afterAll, beforeAll, expect, it } from 'vitest';
import { code, type Panel, startPanel } from './panel.ts';

let panel: Panel;
const people = {} as Record<'admin' | 'emma' | 'hugo' | 'reader', { id: string; cookie: string }>;

const square = (side: number) => ({
  type: 'MultiPolygon',
  coordinates: [
    [
      [
        [0, 0],
        [side, 0],
        [side, side],
        [0, side],
        [0, 0],
      ],
    ],
  ],
});
const ROME = '00000000-0000-8000-8000-000000000001';

beforeAll(async () => {
  panel = await startPanel();
  people.admin = await panel.enter('grace', 'admin');
  people.emma = await panel.enter('emma', 'editor');
  people.hugo = await panel.enter('hugo', 'editor');
  people.reader = await panel.enter('rosa', 'reader');
  const { database } = panel;
  await database
    .insertInto('entity')
    .values([
      { id: ROME, kind: 'polity', slug: 'rome', status: 'published' },
      { id: ROME.replace(/1$/, '2'), kind: 'city', slug: 'rome-city', status: 'published' },
    ])
    .execute();
  await database
    .insertInto('entity_name')
    .values({ entity_id: ROME, lang: 'es', name: 'Roma' })
    .execute();
  await database
    .insertInto('territory_version')
    .values({
      entity_id: ROME,
      valid: '[0027-01-01 BC,0101-01-01)',
      geom: 'SRID=4326;MULTIPOLYGON(((0 0,2 0,2 2,0 2,0 0)))',
      border_precision: 'approximate',
      status: 'published',
      import_batch_id: null,
    })
    .execute();
});
afterAll(() => panel?.close());

const draft = {
  slug: 'rome',
  from: -26,
  to: 14,
  borderPrecision: 'MODERATE',
  borders: square(3),
  source: { title: ' An atlas ', locator: 'p. 12' },
};
const SAVE = `mutation ($id: ID, $change: StateChangeInput!) {
  saveStateChange(id: $id, change: $change) {
    id status author editable slug name from to borderPrecision areaKm2 borders sourceTitle sourceUrl
  }
}`;
const save = (who: keyof typeof people, change: object, id?: string) =>
  panel.ask(SAVE, people[who].cookie, {}, { id, change });
const remove = (who: keyof typeof people, id: string) =>
  panel.ask(`mutation { deleteChange(id: "${id}") }`, people[who].cookie);

it('gives the borders of a state in a year', async () => {
  const { data } = await panel.ask(
    '{ entity(slug: "rome") { on: borders(year: -26) off: borders(year: 101) } }',
  );
  expect(data.entity).toEqual({ on: square(2), off: null });
});

it('keeps a draft, without changing the map', async () => {
  const { data } = await save('emma', draft);
  expect(data.saveStateChange).toMatchObject({
    ...{ status: 'DRAFT', author: 'emma', editable: true, slug: 'rome', name: 'Roma' },
    ...{ from: -26, to: 14, borderPrecision: 'MODERATE', borders: square(3) },
    ...{ sourceTitle: 'An atlas', sourceUrl: null },
  });
  const { id } = data.saveStateChange;
  const changed = await save('emma', { ...draft, to: 20, borders: square(4) }, id);
  expect(changed.data.saveStateChange).toMatchObject({ id, to: 20, borders: square(4) });

  const { entity } = (await panel.ask('{ entity(slug: "rome") { borders(year: 1) } }')).data;
  expect(entity.borders).toEqual(square(2));
});

it('proposes a state that is not on the map', async () => {
  const newState = { name: 'Tartessos', englishName: 'Tartessos', wikidataId: 'Q212056' };
  const { data } = await save('emma', { ...draft, slug: null, newState });
  expect(data.saveStateChange).toMatchObject({ slug: null, name: 'Tartessos' });
});

it('leaves each draft to its author and to administrators', async () => {
  const { id } = (await save('emma', draft)).data.saveStateChange;
  expect(code(await save('reader', draft))).toBe('FORBIDDEN');
  expect(code(await save('hugo', draft, id))).toBe('FORBIDDEN');
  expect(code(await remove('hugo', id))).toBe('FORBIDDEN');

  const LIST = '{ changes { id editable } }';
  expect(code(await panel.ask(LIST))).toBe('FORBIDDEN');
  const seen = (await panel.ask(LIST, people.reader.cookie)).data.changes;
  expect(seen).toContainEqual({ id, editable: false });

  expect((await save('admin', draft, id)).data.saveStateChange.author).toBe('emma');
  expect((await remove('admin', id)).data.deleteChange).toBe(id);
  const gone = await panel.ask(`{ change(id: "${id}") { id } }`, people.emma.cookie);
  expect(gone.data.change).toBeNull();
});

it('does not touch what is no longer a draft', async () => {
  const { id } = (await save('emma', draft)).data.saveStateChange;
  await panel.database
    .updateTable('change')
    .set({ status: 'published' })
    .where('id', '=', id)
    .execute();
  expect(code(await save('admin', draft, id))).toBe('FORBIDDEN');
  expect(code(await remove('admin', id))).toBe('FORBIDDEN');
});

it('repairs a polygon that crosses itself', async () => {
  const bow = [
    [
      [0, 0],
      [2, 2],
      [2, 0],
      [0, 2],
      [0, 0],
    ],
  ];
  const borders = { type: 'MultiPolygon', coordinates: [bow] };
  const { data } = await save('emma', { ...draft, borders });
  expect(data.saveStateChange.borders.coordinates).toHaveLength(2);
});

const ring = (...points: unknown[]) => ({ type: 'MultiPolygon', coordinates: [[points]] });
it.each([
  ['a city', { slug: 'rome-city' }],
  ['no state', { slug: null }],
  ['two states', { newState: { name: 'x', englishName: 'x' } }],
  [
    'a wrong Wikidata id',
    { slug: null, newState: { name: 'x', englishName: 'x', wikidataId: 'P1' } },
  ],
  ['years in reverse', { from: 10, to: 9 }],
  ['a year before the map', { from: -4000 }],
  ['a year to come', { to: 2999 }],
  ['no source', { source: { title: ' ', locator: '' } }],
  [
    'an address that runs code',
    { source: { title: 'x', locator: '', url: 'javascript:alert(1)' } },
  ],
  ['another geometry', { borders: { type: 'Point', coordinates: [0, 0] } }],
  ['text', { borders: 'x' }],
  ['no polygons', { borders: { type: 'MultiPolygon', coordinates: [] } }],
  ['an open ring', { borders: ring([0, 0], [1, 0], [1, 1], [0, 1]) }],
  ['a point out of the world', { borders: ring([0, 0], [181, 0], [1, 1], [0, 0]) }],
  ['a point that is not one', { borders: ring([0, 0], ['1', 0], [1, 1], [0, 0]) }],
  ['a line', { borders: ring([0, 0], [1, 1], [2, 2], [0, 0]) }],
  ['too many points', { borders: ring(...Array(50_001).fill([0, 0])) }],
])('rejects %s', async (_, wrong) => {
  expect(code(await save('emma', { ...draft, ...wrong }))).toBe('BAD_INPUT');
});
