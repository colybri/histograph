import { sql } from 'kysely';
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
      { id: ROME.replace(/1$/, '3'), kind: 'polity', slug: 'greece', status: 'published' },
    ])
    .execute();
  await database
    .insertInto('name_version')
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
    id status author editable slug name from to sourceTitle sourceUrl
    ... on StateChange { borderPrecision areaKm2 borders }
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

it('proposes a region, which is not a state', async () => {
  const newState = { name: 'Blois', englishName: 'Blois', isRegion: true };
  const { id } = (await save('emma', { ...draft, slug: null, newState })).data.saveStateChange;
  const isRegion = async () =>
    (
      await panel.ask(
        `{ proposedChange(id: "${id}") { ... on StateChange { isRegion } } }`,
        people.emma.cookie,
      )
    ).data.proposedChange.isRegion;
  expect(await isRegion()).toBe(true);
  // The draft can turn to a state that is on the map.
  await save('emma', draft, id);
  expect(await isRegion()).toBe(false);
});

it('turns a state into a region, unless it is made of others', async () => {
  const turn = (change: object) =>
    panel.ask(
      `mutation ($change: KindChangeInput!) {
        saveKindChange(change: $change) { slug from to ... on KindChange { isRegion } }
      }`,
      people.emma.cookie,
      {},
      { change },
    );
  const { data } = await turn({ slug: 'rome', isRegion: true });
  expect(data.saveKindChange).toEqual({ slug: 'rome', from: -26, to: 100, isRegion: true });
  expect(code(await turn({ slug: 'rome', isRegion: false }))).toBe('SAME_KIND');
  expect(code(await turn({ slug: 'rome-city', isRegion: true }))).toBe('BAD_INPUT');

  const idOf = (slug: string) =>
    panel.database
      .selectFrom('entity')
      .select('id')
      .where('slug', '=', slug)
      .executeTakeFirstOrThrow();
  const { id } = await panel.database
    .insertInto('entity_relation')
    .values({
      ...{ subject_id: (await idOf('greece')).id, object_id: (await idOf('rome')).id },
      ...{ type: 'part_of', valid: '[0001-01-01,0002-01-01)' },
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  expect(code(await turn({ slug: 'rome', isRegion: true }))).toBe('HAS_PARTS');
  await panel.database.deleteFrom('entity_relation').where('id', '=', id).execute();
});

it('says that a state is an archaeological culture, and only a state', async () => {
  const turn = (change: object) =>
    panel.ask(
      `mutation ($change: KindChangeInput!) {
        saveKindChange(change: $change) { ... on KindChange { isRegion isCulture } }
      }`,
      people.emma.cookie,
      {},
      { change },
    );
  const { data } = await turn({ slug: 'rome', isRegion: false, isCulture: true });
  expect(data.saveKindChange).toEqual({ isRegion: false, isCulture: true });
  expect(code(await turn({ slug: 'rome', isRegion: true, isCulture: true }))).toBe('BAD_INPUT');
  const newState = { name: 'El Argar', englishName: 'El Argar', isCulture: true };
  expect(code(await save('emma', { ...draft, slug: null, newState }))).toBeUndefined();
  const both = { ...newState, isRegion: true };
  expect(code(await save('emma', { ...draft, slug: null, newState: both }))).toBe('BAD_INPUT');
});

it('describes what is on the map, or takes its description away', async () => {
  const describe = (slug: string, description: string | null, id?: string) =>
    panel.ask(
      `mutation ($id: ID, $change: DescriptionChangeInput!) {
        saveDescriptionChange(id: $id, change: $change) {
          __typename id slug from to ... on DescriptionChange { description }
        }
      }`,
      people.emma.cookie,
      {},
      { id, change: { slug, description, source: draft.source } },
    );
  await panel.database
    .insertInto('city_version')
    .values({
      ...{ entity_id: ROME.replace(/1$/, '2'), location: 'SRID=4326;POINT(12.5 41.9)' },
      ...{ valid: '[0753-01-01 BC,2001-01-01)', since: 'founded', prominence: 1 },
      import_batch_id: null,
    })
    .execute();
  const { id, ...saved } = (await describe('rome-city', ' Seven hills. ')).data
    .saveDescriptionChange;
  expect(saved).toMatchObject({
    ...{ __typename: 'DescriptionChange', slug: 'rome-city', from: -752 },
    description: 'Seven hills.',
  });
  const { data } = await describe('rome', '', id);
  expect(data.saveDescriptionChange).toMatchObject({ slug: 'rome', from: -26, description: null });
  expect(code(await describe('rome', 'a'.repeat(4001)))).toBe('BAD_INPUT');
});

it('leaves each draft to its author and to administrators', async () => {
  const { id } = (await save('emma', draft)).data.saveStateChange;
  expect(code(await save('reader', draft))).toBe('FORBIDDEN');
  expect(code(await save('hugo', draft, id))).toBe('FORBIDDEN');
  expect(code(await remove('hugo', id))).toBe('FORBIDDEN');

  const LIST = '{ proposedChanges { id editable } }';
  expect(code(await panel.ask(LIST))).toBe('FORBIDDEN');
  const seen = (await panel.ask(LIST, people.reader.cookie)).data.proposedChanges;
  expect(seen).toContainEqual({ id, editable: false });

  expect((await save('admin', draft, id)).data.saveStateChange.author).toBe('emma');
  expect((await remove('admin', id)).data.deleteChange).toBe(id);
  const gone = await panel.ask(`{ proposedChange(id: "${id}") { id } }`, people.emma.cookie);
  expect(gone.data.proposedChange).toBeNull();
});

it('does not touch what is no longer a draft', async () => {
  const { id } = (await save('emma', draft)).data.saveStateChange;
  await panel.database
    .updateTable('change')
    .set({ status: 'published', published_at: new Date() })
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

const city = {
  slug: 'rome-city',
  ...{ from: -752, to: 2000, longitude: 12.5, latitude: 41.9, since: 'FOUNDED' },
  source: { title: 'An atlas', locator: '' },
};
const relation = {
  ...{ subject: 'rome-city', type: 'CAPITAL_OF', object: 'rome', holds: true, from: -26, to: 100 },
  source: { title: 'An atlas', locator: '' },
};
const saveAs = (type: 'City' | 'Relation', change: object, id?: string) =>
  panel.ask(
    `mutation ($id: ID, $change: ${type}ChangeInput!) {
      save${type}Change(id: $id, change: $change) { id }
    }`,
    people.emma.cookie,
    {},
    { id, change },
  );
const read = async (id: string) =>
  (
    await panel.ask(
      `{ proposedChange(id: "${id}") {
        __typename slug name from to editable
        ... on CityChange { englishName longitude latitude since isSite newDescription }
        ... on RelationChange { type holds objectSlug objectName }
      } }`,
      people.emma.cookie,
    )
  ).data.proposedChange;

it('keeps the place and the years of a city', async () => {
  const { id } = (await saveAs('City', city)).data.saveCityChange;
  expect(await read(id)).toMatchObject({
    ...{ __typename: 'CityChange', slug: 'rome-city', from: -752, to: 2000, editable: true },
    ...{ longitude: 12.5, latitude: 41.9, since: 'FOUNDED' },
  });
  const newCity = { name: 'Gadir', englishName: 'Gades' };
  await saveAs('City', { ...city, slug: null, newCity, latitude: 36.5 }, id);
  expect(await read(id)).toMatchObject({ slug: null, name: 'Gadir', latitude: 36.5 });
  const mine = { ...newCity, isSite: true, description: 'Of silver.' };
  await saveAs('City', { ...city, slug: null, newCity: mine }, id);
  expect(await read(id)).toMatchObject({ isSite: true, newDescription: 'Of silver.' });
});

it('keeps a relation, and that one did not exist', async () => {
  const { id } = (await saveAs('Relation', relation)).data.saveRelationChange;
  expect(await read(id)).toMatchObject({
    ...{ __typename: 'RelationChange', slug: 'rome-city', type: 'CAPITAL_OF', holds: true },
    ...{ objectSlug: 'rome', objectName: 'Roma', from: -26, to: 100 },
  });
  await saveAs('Relation', { ...relation, object: 'greece', holds: false }, id);
  expect(await read(id)).toMatchObject({ objectSlug: 'greece', holds: false });
});

it('says what each relation can go from and to', async () => {
  const { data } = await panel.ask('{ relationTypes { type subject object } }');
  expect(data.relationTypes).toContainEqual({
    type: 'LOCATED_IN',
    subject: 'CITY',
    object: 'POLITY',
  });
});

it.each([
  ['a city out of the world', 'City', { ...city, latitude: 91 }],
  ['a state as a city', 'City', { ...city, slug: 'rome' }],
  ['a relation from a state that only cities have', 'Relation', { ...relation, subject: 'greece' }],
  [
    'a state related to itself',
    'Relation',
    { ...relation, type: 'PART_OF', subject: 'rome', object: 'rome' },
  ],
  ['a relation with nobody', 'Relation', { ...relation, object: 'nowhere' }],
  ['a relation without a source', 'Relation', { ...relation, source: { title: '', locator: '' } }],
] as const)('rejects %s', async (_, type, change) => {
  expect(code(await saveAs(type, change))).toBe('BAD_INPUT');
});

it('does not turn a change into one of another kind', async () => {
  const { id } = (await saveAs('City', city)).data.saveCityChange;
  expect(code(await saveAs('Relation', relation, id))).toBe('BAD_INPUT');
});

it('still gives the changes of states with the fields from before', async () => {
  const state = (await save('emma', draft)).data.saveStateChange.id;
  const other = (await saveAs('City', city)).data.saveCityChange.id;
  const { data } = await panel.ask(
    `{ changes { id } state: change(id: "${state}") { id } city: change(id: "${other}") { id } }`,
    people.emma.cookie,
  );
  expect(data.changes).toContainEqual({ id: state });
  expect(data.changes).not.toContainEqual({ id: other });
  expect(data).toMatchObject({ state: { id: state }, city: null });
});

const step = async (who: keyof typeof people, id: string, name: string, note?: string) => {
  const answer = await panel.ask(
    `mutation ($id: ID!, $step: ChangeStep!, $note: String) {
      stepChange(id: $id, step: $step, note: $note) { status steps updating deletable }
    }`,
    people[who].cookie,
    {},
    { id, step: name, note },
  );
  return answer.data?.stepChange ?? code(answer);
};
const saved = async (change: object = draft) =>
  (await save('emma', change)).data.saveStateChange.id as string;

it('goes from a draft to the map and back, and remembers who did it', async () => {
  const id = await saved();
  expect(await step('emma', id, 'SUBMIT')).toMatchObject({ status: 'REVIEW', steps: ['REOPEN'] });
  expect(code(await save('emma', draft, id))).toBe('FORBIDDEN');
  expect(await step('emma', id, 'PUBLISH')).toBe('FORBIDDEN');
  expect(await step('hugo', id, 'REOPEN')).toBe('FORBIDDEN');
  expect(await step('admin', id, 'REJECT', ' ')).toBe('BAD_INPUT');
  expect(await step('admin', id, 'REJECT', 'Which page?')).toMatchObject({ status: 'REJECTED' });
  await step('emma', id, 'REOPEN');
  await step('emma', id, 'SUBMIT', 'Page 12');
  expect(await step('admin', id, 'PUBLISH')).toEqual({
    ...{ status: 'PUBLISHED', steps: ['UNDO'], updating: true, deletable: false },
  });

  // The worker does this.
  await panel.database.updateTable('change').set({ applied_at: new Date() }).execute();
  expect(await step('emma', id, 'UNDO')).toBe('FORBIDDEN');
  // It cannot change until the worker takes it off the map.
  expect(await step('admin', id, 'UNDO')).toMatchObject({ status: 'UNDONE', steps: [] });
  await panel.database.updateTable('change').set({ applied_at: null }).execute();
  expect(await step('emma', id, 'REOPEN')).toMatchObject({ status: 'DRAFT', deletable: false });
  expect(code(await remove('emma', id))).toBe('FORBIDDEN');

  const { data } = await panel.ask(
    `{ proposedChange(id: "${id}") { history { step author note } } }`,
    people.reader.cookie,
  );
  const { history } = data.proposedChange;
  expect(history).toHaveLength(7);
  expect(history[1]).toEqual({ step: 'REJECT', author: 'grace', note: 'Which page?' });
});

it('does not undo what later changes need, nor publish what has no state', async () => {
  const newState = { name: 'Tartessos', englishName: 'Tartessos' };
  const first = await saved({ ...draft, slug: null, newState });
  await step('emma', first, 'SUBMIT');
  await step('admin', first, 'PUBLISH');
  // The worker gives the state the id of the change that adds it.
  const entity = { id: first, kind: 'polity', slug: 'tartessos', status: 'published' as const };
  await panel.database.insertInto('entity').values(entity).execute();
  const later = await saved({ ...draft, slug: 'tartessos' });
  await step('emma', later, 'SUBMIT');
  await step('admin', later, 'PUBLISH');
  expect(await step('admin', first, 'UNDO')).toBe('IN_USE');
  await step('admin', later, 'UNDO');
  expect(await step('admin', first, 'UNDO')).toMatchObject({ status: 'UNDONE' });

  await step('emma', later, 'REOPEN');
  await step('emma', later, 'SUBMIT');
  await panel.database.deleteFrom('entity').where('id', '=', first).execute();
  expect(await step('admin', later, 'PUBLISH')).toBe('NOT_ON_MAP');
});

it('says how many later changes touch the same', async () => {
  const later = async (id: string) =>
    (await panel.ask(`{ proposedChange(id: "${id}") { laterChanges } }`, people.admin.cookie)).data
      .proposedChange.laterChanges;
  const publish = async (from: number, to: number) => {
    const id = await saved({ ...draft, from, to });
    await step('emma', id, 'SUBMIT');
    await step('admin', id, 'PUBLISH');
    return id;
  };
  const first = await publish(500, 520);
  expect(await later(first)).toBe(0);
  const second = await publish(510, 530);
  await publish(521, 540);
  await saved({ ...draft, from: 500, to: 520 });
  // Only the ones that are published, and share some year with it.
  expect(await later(first)).toBe(1);
  expect(await later(second)).toBe(1);
  await step('admin', second, 'UNDO');
  expect(await later(first)).toBe(0);
  expect(await later(second)).toBe(0);
});

it('keeps a name and a colour, with what says something else later', async () => {
  const send = async (field: string, input: string, change: object, more = '') =>
    panel.ask(
      `mutation ($change: ${input}!) { ${field}(change: $change) { id name from to sourceTitle ${more} } }`,
      people.emma.cookie,
      {},
      { change },
    );
  const { source, slug } = draft;
  const rename = (change: object) =>
    send(
      'saveNameChange',
      'NameChangeInput',
      { slug, from: 1, to: 50, source, ...change },
      'from to ... on NameChange { newName newEnglishName isGeneral }',
    );
  const { saveNameChange } = (await rename({ name: ' Urbe ' })).data;
  expect(saveNameChange).toMatchObject({ name: 'Roma', newName: 'Urbe', newEnglishName: null });
  expect(code(await rename({ name: ' ' }))).toBe('BAD_INPUT');

  const paint = (change: object) =>
    send(
      'saveColourChange',
      'ColourChangeInput',
      { slug, hue: 3, shade: 2, ...change },
      '... on ColourChange { colour { hue shade } }',
    );
  const { saveColourChange } = (await paint({})).data;
  // Its years are the ones of the state on the map.
  expect(saveColourChange).toMatchObject({ from: -26, to: 100, colour: { hue: 3, shade: 2 } });
  expect(code(await paint({ hue: 12 }))).toBe('BAD_INPUT');
  expect(code(await paint({ slug: 'rome-city' }))).toBe('BAD_INPUT');

  const publish = async (id: string) => {
    await step('emma', id, 'SUBMIT');
    await step('admin', id, 'PUBLISH');
    return id;
  };
  const later = async (id: string) =>
    (await panel.ask(`{ proposedChange(id: "${id}") { laterChanges } }`, people.admin.cookie)).data
      .proposedChange.laterChanges;
  const name = await publish(saveNameChange.id);
  const colour = await publish(saveColourChange.id);
  await publish((await rename({ englishName: 'City' })).data.saveNameChange.id);
  expect(await later(name)).toBe(0);
  await publish((await rename({ name: 'Ciudad', from: 50, to: 60 })).data.saveNameChange.id);
  expect(await later(name)).toBe(1);

  // A general one has the years of the state, and says nothing of the others.
  const whole = (await rename({ name: 'Roma eterna', isGeneral: true })).data.saveNameChange;
  expect(whole).toMatchObject({ from: -26, to: 100, newName: 'Roma eterna', isGeneral: true });
  expect(code(await rename({ name: 'Urbe', isGeneral: true, slug: 'rome-city' }))).toBe(
    'BAD_INPUT',
  );
  await publish(whole.id);
  expect(await later(name)).toBe(1);
  expect(await later(whole.id)).toBe(0);
  await publish((await rename({ name: 'La Roma', isGeneral: true })).data.saveNameChange.id);
  expect(await later(whole.id)).toBe(1);
  await publish((await paint({ hue: 4 })).data.saveColourChange.id);
  expect(await later(colour)).toBe(1);
});

it('keeps a dispute with its parties', async () => {
  const send = (change: object, id?: string) =>
    panel.ask(
      `mutation ($id: ID, $change: DisputeChangeInput!) {
        saveDisputeChange(id: $id, change: $change) {
          id slug name from to
          ... on DisputeChange {
            disputeName disputeEnglishName holds borders parties { role name slug from to }
          }
        }
      }`,
      people.emma.cookie,
      {},
      { id, change },
    );
  const valley = {
    ...{ name: 'Valle', englishName: 'Valley', holds: true, from: 1, to: 50 },
    ...{ borders: square(1), source: draft.source },
    parties: [
      { role: 'CONTROLS', name: 'Roma', slug: 'rome' },
      { role: 'CLAIMS', name: 'Rebeldes', from: 10, to: 20 },
    ],
  };
  const { id, ...saved } = (await send(valley)).data.saveDisputeChange;
  expect(saved).toEqual({
    ...{ slug: null, name: 'Valle', from: 1, to: 50, holds: true, borders: square(1) },
    ...{ disputeName: 'Valle', disputeEnglishName: 'Valley' },
    parties: [
      { role: 'CONTROLS', name: 'Roma', slug: 'rome', from: 1, to: 50 },
      { role: 'CLAIMS', name: 'Rebeldes', slug: null, from: 10, to: 20 },
    ],
  });
  const [rome] = valley.parties;
  const again = await send({ ...valley, parties: [rome] }, id);
  expect(again.data.saveDisputeChange.parties).toHaveLength(1);
  expect(code(await send({ ...valley, parties: [] }))).toBe('BAD_INPUT');
  expect(code(await send({ ...valley, parties: [{ ...rome, to: 51 }] }))).toBe('BAD_INPUT');
  expect(code(await send({ ...valley, slug: 'nowhere' }))).toBe('BAD_INPUT');

  // The worker does this.
  await step('emma', id, 'SUBMIT');
  await step('admin', id, 'PUBLISH');
  await sql`
    INSERT INTO dispute_version (id, dispute_id, slug, name_es, name_en, valid, geom, change_id)
    SELECT change_id, change_id, 'valley', name_es, name_en, valid, geom, change_id
    FROM change_dispute WHERE change_id = ${id}
  `.execute(panel.database);
  const { data } = await panel.ask(
    '{ disputes { slug name } dispute(slug: "valley") { from to borders parties { name } } }',
  );
  expect(data.disputes).toEqual([{ slug: 'valley', name: 'Valle' }]);
  expect(data.dispute).toEqual({ from: 1, to: 50, borders: square(1), parties: [] });

  const later = (await send({ ...valley, slug: 'valley', holds: false })).data.saveDisputeChange;
  expect(later).toMatchObject({ slug: 'valley', name: 'Valle', holds: false });
  await step('emma', later.id, 'SUBMIT');
  expect(await step('admin', later.id, 'PUBLISH')).toMatchObject({ status: 'PUBLISHED' });
  // The later one needs what this one added.
  expect(await step('admin', id, 'UNDO')).toBe('IN_USE');
});

it('keeps a name of a place, and the state that used it', async () => {
  const send = (change: object, id?: string) =>
    panel.ask(
      `mutation ($id: ID, $change: PlaceNameChangeInput!) {
        savePlaceNameChange(id: $id, change: $change) {
          id slug name from to
          ... on PlaceNameChange {
            placeKind placeName placeEnglishName holds longitude latitude
            usedBySlug refersToSlug refersToName
          }
        }
      }`,
      people.emma.cookie,
      {},
      { id, change },
    );
  const latium = {
    ...{ kind: 'TOPONYM', name: 'Lacio', englishName: 'Latium', holds: true, from: 1, to: 50 },
    ...{ longitude: 12.5, latitude: 41.7, usedBy: 'rome', refersTo: 'rome-city' },
    source: draft.source,
  };
  const { id, ...saved } = (await send(latium)).data.savePlaceNameChange;
  expect(saved).toMatchObject({
    ...{ slug: null, name: 'Lacio', from: 1, to: 50, holds: true, placeKind: 'TOPONYM' },
    ...{ placeName: 'Lacio', placeEnglishName: 'Latium', longitude: 12.5, latitude: 41.7 },
    ...{ usedBySlug: 'rome', refersToSlug: 'rome-city' },
  });
  // Only the name in Spanish and the state are needed.
  const { englishName, refersTo, ...least } = latium;
  const again = (await send({ ...least, kind: 'ETHNONYM' }, id)).data.savePlaceNameChange;
  expect(again).toMatchObject({
    ...{ placeKind: 'ETHNONYM', placeEnglishName: null, refersToSlug: null, refersToName: null },
  });
  await send(latium, id);
  expect(code(await send({ ...latium, latitude: 91 }))).toBe('BAD_INPUT');
  expect(code(await send({ ...latium, name: ' ' }))).toBe('BAD_INPUT');
  expect(code(await send({ ...latium, usedBy: 'rome-city' }))).toBe('BAD_INPUT');
  expect(code(await send({ ...latium, refersTo: 'rome' }))).toBe('BAD_INPUT');
  expect(code(await send({ ...latium, slug: 'nowhere' }))).toBe('BAD_INPUT');

  // The worker does this.
  await step('emma', id, 'SUBMIT');
  await step('admin', id, 'PUBLISH');
  await sql`
    INSERT INTO place_name_version (id, place_name_id, slug, kind, name_es, name_en, valid,
      location, used_by_id, refers_to_id, layer, current, holds, change_id)
    SELECT change_id, change_id, 'latium', kind, name_es, name_en, valid, location, used_by_id,
      refers_to_id, 1, true, holds, change_id
    FROM change_place_name WHERE change_id = ${id}
  `.execute(panel.database);
  const { data } = await panel.ask(
    '{ placeNames { slug kind name } placeName(slug: "latium") { from to longitude usedBySlug refersToSlug } }',
  );
  expect(data.placeNames).toEqual([{ slug: 'latium', kind: 'TOPONYM', name: 'Lacio' }]);
  expect(data.placeName).toEqual({
    ...{ from: 1, to: 50, longitude: 12.5, usedBySlug: 'rome', refersToSlug: 'rome-city' },
  });

  const gone = (await send({ ...latium, slug: 'latium', holds: false })).data.savePlaceNameChange;
  expect(gone).toMatchObject({ slug: 'latium', name: 'Lacio', holds: false });
  await step('emma', gone.id, 'SUBMIT');
  expect(await step('admin', gone.id, 'PUBLISH')).toMatchObject({ status: 'PUBLISHED' });
  // The later one needs what this one added.
  expect(await step('admin', id, 'UNDO')).toBe('IN_USE');
});

it('keeps a resource, with what its kind has and the cards that have it', async () => {
  const send = (change: object, id?: string) =>
    panel.ask(
      `mutation ($id: ID, $change: ResourceChangeInput!) {
        saveResourceChange(id: $id, change: $change) {
          id slug name from to sourceTitle
          ... on ResourceChange {
            resourceKind holds
            proposed {
              slug kind title url authors year language publisher minutes doi isbn licence
              position from to entities { slug }
            }
          }
        }
      }`,
      people.emma.cookie,
      {},
      { id, change },
    );
  const article = {
    ...{ kind: 'ARTICLE', title: ' The fall of Rome ', authors: 'A. Author', year: 1998 },
    ...{ language: 'EN', publisher: 'Journal of Rome', doi: 'https://doi.org/10.1000/182' },
    ...{ entities: ['rome', 'rome'], holds: true, position: 2 },
  };
  const { id, ...saved } = (await send(article)).data.saveResourceChange;
  expect(saved).toEqual({
    // The years of its card.
    ...{ slug: null, name: 'The fall of Rome', from: -26, to: 100, sourceTitle: 'Histograph' },
    ...{ resourceKind: 'ARTICLE', holds: true },
    proposed: {
      ...{ slug: null, kind: 'ARTICLE', title: 'The fall of Rome', url: null },
      ...{ authors: 'A. Author', year: 1998, language: 'en', publisher: 'Journal of Rome' },
      ...{ minutes: null, doi: '10.1000/182', isbn: null, licence: null, position: 2 },
      ...{ from: null, to: null, entities: [{ slug: 'rome' }] },
    },
  });

  const video = { ...article, kind: 'VIDEO', doi: null, minutes: 50, url: 'https://example.org/v' };
  const again = (await send({ ...video, from: -10, to: 20 }, id)).data.saveResourceChange;
  expect(again).toMatchObject({ from: -10, to: 20, resourceKind: 'VIDEO' });
  expect(again.proposed).toMatchObject({ minutes: 50, doi: null, from: -10, to: 20 });
  const book = { ...article, kind: 'MONOGRAPH', doi: null };
  for (const isbn of ['978-84-376-0494-7', '84-376-0494-X', null]) {
    expect(code(await send({ ...book, isbn }, id))).toBeUndefined();
  }

  for (const wrong of [
    { ...article, title: ' ' },
    { ...article, doi: '182' },
    { ...article, doi: null },
    { ...article, minutes: 5 },
    { ...article, language: 'Spanish' },
    { ...article, year: 3000 },
    { ...article, position: 0 },
    { ...article, from: 5 },
    { ...article, from: 5, to: 4 },
    { ...article, from: -9000, to: 4 },
    { ...article, url: 'javascript:alert(1)' },
    { ...article, entities: [] },
    { ...article, entities: ['atlantis'] },
    { ...article, slug: 'nothing' },
    { ...video, url: null },
    { ...book, isbn: '978-84-376-0494-8' },
  ]) {
    expect(code(await send(wrong)), JSON.stringify(wrong)).toBe('BAD_INPUT');
  }

  await send(article, id);
  const { data } = await panel.ask(
    '{ proposedChanges(first: 50, filter: { about: "rome" }) { id } }',
    people.emma.cookie,
  );
  expect(data.proposedChanges).toContainEqual({ id });
  await step('emma', id, 'SUBMIT');
  expect(await step('admin', id, 'PUBLISH')).toMatchObject({ status: 'PUBLISHED' });
});

it('keeps a route, with its legs and its states', async () => {
  const send = (change: object, id?: string) =>
    panel.ask(
      `mutation ($id: ID, $change: RouteChangeInput!) {
        saveRouteChange(id: $id, change: $change) {
          id slug name from to
          ... on RouteChange {
            routeKind routeName routeEnglishName routeDescription resource holds
            routeSubtypeName otherKinds
            legs { line from to medium certainty direction importance } states { slug from to }
          }
        }
      }`,
      people.emma.cookie,
      {},
      { id, change },
    );
  const line = (...coordinates: number[][]) => ({ type: 'LineString', coordinates });
  const [south, north] = [line([12.5, 41.9], [14.2, 41.1]), line([14.2, 41.1], [17.9, 40.6])];
  const ofSea = { medium: 'SEA', certainty: 'KNOWN', direction: 'FORWARD', importance: 3 };
  const plain = { medium: 'LAND', certainty: 'APPROXIMATE', direction: 'NONE', importance: 2 };
  const appia = {
    ...{ kind: 'ROAD', name: 'Vía Apia', englishName: 'Appian Way', holds: true },
    ...{ description: 'Hacia Brindisi.', resource: ' ' },
    ...{ from: 1, to: 50, source: draft.source, states: [{ slug: 'rome' }] },
    legs: [{ line: south }, { line: north, from: 10, to: 40, ...ofSea }],
    // In any case and without accents.
    ...{ subtype: 'calzada', otherKinds: ['TRADE', 'CULTURAL'] },
  };
  const { id, ...saved } = (await send(appia)).data.saveRouteChange;
  expect(saved).toEqual({
    ...{ slug: null, name: 'Vía Apia', from: 1, to: 50, routeKind: 'ROAD', holds: true },
    ...{ routeName: 'Vía Apia', routeEnglishName: 'Appian Way' },
    ...{ routeDescription: 'Hacia Brindisi.', resource: null },
    ...{ routeSubtypeName: 'Calzada', otherKinds: ['TRADE', 'CULTURAL'] },
    legs: [
      { line: south, from: 1, to: 50, ...plain },
      { line: north, from: 10, to: 40, ...ofSea },
    ],
    states: [{ slug: 'rome', from: 1, to: 50 }],
  });
  // A river can be of nobody, and a point that repeats does not count.
  const river = { ...appia, kind: 'RIVER', states: [], subtype: null, otherKinds: [] };
  const doubled = line([1, 1], [1, 1], [2, 2]);
  const again = (await send({ ...river, legs: [{ line: doubled }] }, id)).data.saveRouteChange;
  expect(again).toMatchObject({ routeKind: 'RIVER', states: [] });
  expect(again.legs).toEqual([
    { line: line([1, 1], [2, 2]), from: 1, to: 50, ...plain, medium: 'RIVER' },
  ]);
  await send(appia, id);
  for (const wrong of [
    { states: [] },
    { states: [{ slug: 'rome-city' }] },
    { states: [{ slug: 'rome', from: 0 }] },
    { legs: [] },
    { legs: [{ line: line([1, 1], [1, 1]) }] },
    { legs: [{ line: line([1, 1], [181, 1]) }] },
    { legs: [{ line: { type: 'Point', coordinates: [1, 1] } }] },
    { legs: [{ line: south, from: 40, to: 30 }] },
    { legs: [{ line: south, to: 51 }] },
    { legs: [{ line: south, importance: 4 }] },
    { subtype: 'Trashumancia' },
    { otherKinds: ['ROAD'] },
    { otherKinds: ['RIVER'] },
    { kind: 'RIVER', subtype: null },
    { slug: 'nowhere' },
  ]) {
    expect(code(await send({ ...appia, ...wrong }))).toBe('BAD_INPUT');
  }

  // The worker does this.
  await step('emma', id, 'SUBMIT');
  await step('admin', id, 'PUBLISH');
  await sql`
    WITH version AS (
      INSERT INTO route_version (id, route_id, slug, kind, name_es, name_en, valid, layer, current, holds, change_id)
      SELECT change_id, change_id, 'appian-way', kind, name_es, name_en, valid, 1, true, holds, change_id
      FROM change_route WHERE change_id = ${id} RETURNING id, valid
    ), legs AS (
      INSERT INTO route_leg SELECT id, position, geom, coalesce(l.valid, version.valid),
        medium, certainty, direction, importance
      FROM version JOIN change_route_leg l ON change_id = id
    )
    INSERT INTO route_state SELECT id, position, entity_id, coalesce(s.valid, version.valid)
    FROM version JOIN change_route_state s ON change_id = id
  `.execute(panel.database);
  const { data } = await panel.ask(
    '{ routes { slug kind name } route(slug: "appian-way") { from to legs { line from to medium certainty direction importance } states { slug } } }',
  );
  expect(data.routes).toEqual([{ slug: 'appian-way', kind: 'ROAD', name: 'Vía Apia' }]);
  expect(data.route).toEqual({ from: 1, to: 50, legs: saved.legs, states: [{ slug: 'rome' }] });

  const gone = (await send({ ...appia, slug: 'appian-way', holds: false })).data.saveRouteChange;
  expect(gone).toMatchObject({ slug: 'appian-way', name: 'Vía Apia', holds: false });
  await step('emma', gone.id, 'SUBMIT');
  expect(await step('admin', gone.id, 'PUBLISH')).toMatchObject({ status: 'PUBLISHED' });
  // The later one needs what this one added.
  expect(await step('admin', id, 'UNDO')).toBe('IN_USE');
});

it('keeps a journey, with its dates, its stops and who made it', async () => {
  const send = (change: object) =>
    panel.ask(
      `mutation ($change: RouteChangeInput!) {
        saveRouteChange(change: $change) {
          id
          ... on RouteChange {
            journey routeCalendar
            legs {
              from to direction branch stage
              departed { year month day } arrived { year month day } source { title url locator }
            }
            states { slug name isNamed role }
            stops { role slug name isNamed longitude latitude date { year month day } }
          }
        }
      }`,
      people.emma.cookie,
      {},
      { change },
    );
  const line = (...coordinates: number[][]) => ({ type: 'LineString', coordinates });
  const date = (year: number, month: number | null = null, day: number | null = null) => ({
    ...{ year, month, day },
  });
  const log = { title: 'El cuaderno de bitácora', url: null, locator: 'f. 3' };
  const voyage = {
    ...{ kind: 'EXPLORATION', name: 'Viaje', holds: true, journey: true, calendar: 'JULIAN' },
    ...{ from: 10, to: 12, source: draft.source },
    states: [
      { slug: 'rome', role: 'PROMOTED' },
      { name: ' Elcano ', role: 'TRAVELLED' },
    ],
    legs: [
      { line: line([0, 0], [1, 1]), departed: date(10, 9, 20), stage: 'Ida', source: log },
      {
        ...{ line: line([1, 1], [2, 2]), departed: date(11), arrived: date(12, 5) },
        ...{ branch: 'La Trinidad', direction: 'BACKWARD' },
      },
    ],
    stops: [
      { role: 'ORIGIN', slug: 'rome-city', date: date(10, 9, 20) },
      { role: 'DESTINATION', name: 'Tidore', longitude: 127.4, latitude: 0.7 },
    ],
  };
  const answer = await send(voyage);
  expect(answer.errors).toBeUndefined();
  expect(answer.data.saveRouteChange).toMatchObject({
    ...{ journey: true, routeCalendar: 'JULIAN' },
    legs: [
      {
        ...{ from: 10, to: 10, direction: 'FORWARD', branch: null, stage: 'Ida', source: log },
        ...{ departed: date(10, 9, 20), arrived: date(10, 9, 20) },
      },
      {
        ...{ from: 11, to: 12, direction: 'BACKWARD', branch: 'La Trinidad', stage: null },
        ...{ departed: date(11), arrived: date(12, 5), source: null },
      },
    ],
    states: [
      { slug: 'rome', isNamed: false, role: 'PROMOTED' },
      { slug: null, name: 'Elcano', isNamed: true, role: 'TRAVELLED' },
    ],
    stops: [
      { role: 'ORIGIN', slug: 'rome-city', isNamed: false, date: date(10, 9, 20) },
      {
        ...{ role: 'DESTINATION', slug: null, name: 'Tidore', isNamed: true, date: null },
        ...{ longitude: 127.4, latitude: 0.7 },
      },
    ],
  });
  const [first, second] = voyage.legs;
  for (const wrong of [
    { kind: 'RIVER' },
    { legs: [{ line: first?.line }] },
    // Before the route, and arriving before leaving.
    { legs: [{ ...first, departed: date(9) }] },
    { legs: [{ ...second, arrived: date(10) }] },
    // The second one leaves before the first one.
    { legs: [{ ...second, branch: null }, first] },
    { states: [{ slug: 'rome', name: 'Roma' }] },
    { states: [{ role: 'TRAVELLED' }] },
    { stops: [{ role: 'STOP', slug: 'rome' }] },
    { stops: [{ role: 'STOP', name: 'Sin punto' }] },
    { stops: [{ role: 'STOP', slug: 'rome-city', date: date(13) }] },
  ]) {
    expect(code(await send({ ...voyage, ...wrong })), JSON.stringify(wrong)).toBe('BAD_INPUT');
  }
  // Also with a participant and a stop that are not on the map.
  const { id } = answer.data.saveRouteChange;
  await step('emma', id, 'SUBMIT');
  expect(await step('admin', id, 'PUBLISH')).toMatchObject({ status: 'PUBLISHED' });
});

it('keeps what was taken along a route, its figures, its causes, its war and what it is part of', async () => {
  const send = (change: object) =>
    panel.ask(
      `mutation ($change: RouteChangeInput!) {
        saveRouteChange(change: $change) {
          id
          ... on RouteChange {
            resource goods { name direction leg } causes parentSlug ofWarSlug legs { from }
            figures { quantity unit from to source { title url locator } }
          }
        }
      }`,
      people.emma.cookie,
      {},
      { change },
    );
  const line = {
    type: 'LineString',
    coordinates: [
      [0, 0],
      [1, 1],
    ],
  };
  const register = { title: 'Un registro', url: null, locator: 'p. 7' };
  const trade = {
    ...{ kind: 'MIGRATION', otherKinds: ['TRADE'], name: 'Trata', holds: true },
    ...{ from: 10, to: 40, source: draft.source, states: [{ name: 'Mercaderes' }] },
    legs: [{ line }, { line }],
    goods: [{ name: ' Oro ', direction: 'BACKWARD', leg: 2 }, { name: 'Sal' }],
    figures: [
      { quantity: 12500000, unit: 'personas' },
      { quantity: 0.5, unit: 'toneladas', from: 20, to: 30, source: register },
    ],
    causes: ['FORCED', 'ECONOMIC', 'FORCED'],
  };
  const saved = await send(trade);
  expect(saved.errors).toBeUndefined();
  expect(saved.data.saveRouteChange).toMatchObject({
    ...{ resource: 'Oro', causes: ['FORCED', 'ECONOMIC'], parentSlug: null, ofWarSlug: null },
    goods: [
      { name: 'Oro', direction: 'BACKWARD', leg: 2 },
      { name: 'Sal', direction: 'NONE', leg: null },
    ],
    figures: [
      { quantity: 12500000, unit: 'personas', from: 10, to: 40, source: null },
      { quantity: 0.5, unit: 'toneladas', from: 20, to: 30, source: register },
    ],
  });
  // The programs of before the goods.
  const { goods: _, ...before } = trade;
  expect((await send({ ...before, resource: 'Cobre' })).data.saveRouteChange).toMatchObject({
    goods: [{ name: 'Cobre', direction: 'NONE', leg: null }],
  });
  const group = { ...trade, legs: [], goods: [], gathers: true };
  expect((await send(group)).data.saveRouteChange).toMatchObject({ legs: [], resource: null });
  for (const wrong of [
    { legs: [] },
    { gathers: true },
    { legs: [], goods: [], gathers: true, journey: true },
    { goods: [{ name: ' ' }] },
    { goods: [{ name: 'Oro', leg: 3 }] },
    { figures: [{ quantity: 0, unit: 'personas' }] },
    { figures: [{ quantity: 1, unit: '' }] },
    { figures: [{ quantity: 1, unit: 'personas', to: 41 }] },
    { kind: 'TRADE', otherKinds: [] },
    { war: 'nothing' },
    { otherKinds: ['MILITARY'], war: 'nothing' },
    { parent: 'nothing' },
  ]) {
    expect(code(await send({ ...trade, ...wrong })), JSON.stringify(wrong)).toBe('BAD_INPUT');
  }

  // The worker does this.
  const add = async (slug: string, parent: string | null) => {
    const { id } = (await send({ ...group, name: slug, parent })).data.saveRouteChange;
    await step('emma', id, 'SUBMIT');
    expect(await step('admin', id, 'PUBLISH')).toMatchObject({ status: 'PUBLISHED' });
    await sql`
      INSERT INTO route_version (id, route_id, slug, kind, name_es, valid, layer, current, holds, change_id, parent_id)
      SELECT change_id, change_id, ${slug}, kind, name_es, valid, 1, true, holds, change_id, parent_id
      FROM change_route WHERE change_id = ${id}
    `.execute(panel.database);
  };
  await add('larger', null);
  await add('smaller', 'larger');
  const { data } = await panel.ask('{ route(slug: "smaller") { parentSlug parentName } }');
  expect(data.route).toEqual({ parentSlug: 'larger', parentName: 'larger' });
  expect(code(await send({ ...group, slug: 'larger', parent: 'larger' }))).toBe('BAD_INPUT');
  expect(code(await send({ ...group, slug: 'larger', parent: 'smaller' }))).toBe('BAD_INPUT');
});

it('lets an administrator add a subtype of route, and take it away while nobody uses it', async () => {
  const add = (name: string, cookie: string | undefined, kind = 'TRADE') =>
    panel.ask(
      `mutation ($kind: RouteKind!, $name: String!) {
        addRouteSubtype(kind: $kind, name: $name) { code kind name custom }
      }`,
      cookie,
      {},
      { kind, name },
    );
  const remove = (of: string) =>
    panel.ask(`mutation { deleteRouteSubtype(code: "${of}") }`, people.admin.cookie);
  expect(code(await add('Del ámbar', people.emma.cookie))).toBe('FORBIDDEN');
  const { data } = await add(' Del  ámbar ', people.admin.cookie);
  const own = { code: 'trade_del_ambar', kind: 'TRADE', name: 'Del ámbar', custom: true };
  expect(data.addRouteSubtype).toEqual(own);
  expect(code(await add('del ambar', people.admin.cookie))).toBe('SUBTYPE_EXISTS');
  expect(code(await add('Del ámbar', people.admin.cookie, 'RIVER'))).toBe('BAD_INPUT');
  const all = (await panel.ask('{ routeSubtypes { code kind name custom } }')).data.routeSubtypes;
  expect(all).toContainEqual(own);
  expect(all).toContainEqual({
    ...{ code: 'transhumance', kind: 'TRADE', name: 'Trashumancia', custom: false },
  });

  expect(code(await remove('transhumance'))).toBe('BAD_INPUT');
  await sql`
    WITH added AS (
      INSERT INTO change (author_id, new_name_es, source_title, locator)
      SELECT id, 'Ruta', 'Un atlas', '' FROM member LIMIT 1 RETURNING id
    )
    INSERT INTO change_route (change_id, kind, subtype, name_es, valid, holds)
    SELECT id, 'trade', ${own.code}, 'Ruta', '[0100-01-01,0200-01-01)', true FROM added
  `.execute(panel.database);
  expect(code(await remove(own.code))).toBe('SUBTYPE_IN_USE');
  await sql`DELETE FROM change_route WHERE subtype = ${own.code}`.execute(panel.database);
  await sql`DELETE FROM change WHERE new_name_es = 'Ruta'`.execute(panel.database);
  expect((await remove(own.code)).data.deleteRouteSubtype).toBe(own.code);
});

it('keeps an event, with its date and who took part', async () => {
  const send = (change: object, id?: string) =>
    panel.ask(
      `mutation ($id: ID, $change: EventChangeInput!) {
        saveEventChange(id: $id, change: $change) {
          id slug name from to
          ... on EventChange {
            eventKind forms eventName eventEnglishName holds longitude latitude citySlug result
            ofSiegeSlug ofSiegeName
            first { year month day } last { year month day } approximate calendar
            participants { role name slug leaders won }
          }
        }
      }`,
      people.emma.cookie,
      {},
      { id, change },
    );
  // In the Gregorian calendar it was in the next year.
  const date = { year: 1065, month: 12, day: 30 };
  const attacker = {
    role: 'ATTACKER',
    name: 'Roma',
    slug: 'rome',
    leaders: 'Un cónsul',
    won: true,
  };
  const battle = {
    ...{ forms: ['LAND', 'BOMBARDMENT'] },
    ...{ kind: 'BATTLE', name: 'Batalla de Roma', englishName: 'Battle of Rome', holds: true },
    ...{ first: date, approximate: false, calendar: 'JULIAN', longitude: 12.5, latitude: 41.9 },
    ...{ city: 'rome-city', result: 'Victoria romana', source: draft.source },
    participants: [attacker, { role: 'DEFENDER', name: 'Los galos', won: false }],
  };
  const { id, ...saved } = (await send(battle)).data.saveEventChange;
  expect(saved).toEqual({
    ...{ slug: null, name: 'Batalla de Roma', from: 1065, to: 1065, eventKind: 'BATTLE' },
    forms: ['LAND', 'BOMBARDMENT'],
    ...{ eventName: 'Batalla de Roma', eventEnglishName: 'Battle of Rome', holds: true },
    ...{ first: date, last: date, approximate: false, calendar: 'JULIAN' },
    ...{ longitude: 12.5, latitude: 41.9, citySlug: 'rome-city', result: 'Victoria romana' },
    ...{ ofSiegeSlug: null, ofSiegeName: null },
    participants: [
      attacker,
      { role: 'DEFENDER', name: 'Los galos', slug: null, leaders: null, won: false },
    ],
  });
  // Only the kind, the name, the date and the point are needed.
  const { englishName, city, result, forms, ...least } = battle;
  const siege = { ...least, kind: 'SIEGE', first: { year: 1 }, last: { year: 2, month: 3 } };
  const again = (await send({ ...siege, participants: [] }, id)).data.saveEventChange;
  expect(again).toMatchObject({
    ...{ from: 1, to: 2, citySlug: null, result: null, participants: [] },
    first: { year: 1, month: null, day: null },
    last: { year: 2, month: 3, day: null },
  });
  await send(battle, id);
  for (const wrong of [
    { first: { year: 1065, month: 13 } },
    { first: { year: 1065, day: 3 } },
    { first: { year: 1500, month: 2, day: 29 }, calendar: 'GREGORIAN' },
    { last: { year: 1064 } },
    { last: { ...date, day: 29 } },
    { first: { year: -5000 } },
    { latitude: 91 },
    { name: ' ' },
    { city: 'rome' },
    { participants: [{ ...attacker, slug: 'rome-city' }] },
    { participants: [{ ...attacker, name: '' }] },
    { kind: 'SIEGE' },
    { war: 'nowhere' },
    { siege: 'nowhere' },
    { slug: 'nowhere' },
  ]) {
    expect(code(await send({ ...battle, ...wrong }))).toBe('BAD_INPUT');
  }

  // The worker does this.
  await step('emma', id, 'SUBMIT');
  await step('admin', id, 'PUBLISH');
  await sql`
    WITH version AS (
      INSERT INTO event_version (id, event_id, slug, kind, name_es, name_en, valid, dated, calendar,
        location, place_id, result, layer, current, holds, change_id)
      SELECT change_id, change_id, 'battle-of-rome', kind, name_es, name_en, valid, dated, calendar,
        location, place_id, result, 1, true, holds, change_id
      FROM change_dated_event WHERE change_id = ${id} RETURNING id
    )
    INSERT INTO event_party SELECT p.* FROM version JOIN change_dated_event_party p ON change_id = id
  `.execute(panel.database);
  const { data } = await panel.ask(
    '{ events { slug kind name first { year } } event(slug: "battle-of-rome") { last { day } citySlug participants { slug } } }',
  );
  expect(data.events).toEqual([
    { slug: 'battle-of-rome', kind: 'BATTLE', name: 'Batalla de Roma', first: { year: 1065 } },
  ]);
  expect(data.event).toEqual({
    ...{ last: { day: 30 }, citySlug: 'rome-city' },
    participants: [{ slug: 'rome' }, { slug: null }],
  });

  // Only a siege can have battles in it.
  expect(code(await send({ ...battle, siege: 'battle-of-rome' }))).toBe('BAD_INPUT');
  const become = (kind: string) =>
    sql`UPDATE event_version SET kind = ${kind}, forms = '{}' WHERE change_id = ${id}`.execute(
      panel.database,
    );
  await become('siege');
  const part = (await send({ ...battle, siege: 'battle-of-rome' })).data.saveEventChange;
  expect(part).toMatchObject({ ofSiegeSlug: 'battle-of-rome', ofSiegeName: 'Batalla de Roma' });
  const own = { ...battle, slug: 'battle-of-rome', siege: 'battle-of-rome' };
  expect(code(await send(own))).toBe('BAD_INPUT');
  await become('battle');

  const gone = (await send({ ...battle, slug: 'battle-of-rome', holds: false })).data
    .saveEventChange;
  expect(gone).toMatchObject({ slug: 'battle-of-rome', name: 'Batalla de Roma', holds: false });
  await step('emma', gone.id, 'SUBMIT');
  expect(await step('admin', gone.id, 'PUBLISH')).toMatchObject({ status: 'PUBLISHED' });
  // The later one needs what this one added.
  expect(await step('admin', id, 'UNDO')).toBe('IN_USE');
});

it('keeps a war, with its sides and when each member was in them', async () => {
  const send = (change: object, id?: string) =>
    panel.ask(
      `mutation ($id: ID, $change: WarChangeInput!) {
        saveWarChange(id: $id, change: $change) {
          id slug name from to
          ... on WarChange {
            warKind warName warEnglishName holds calendar approximate result parentSlug parentName
            first { year month } last { year month }
            sides {
              name won
              members { name slug joined { year month day } withdrew { year month day } }
            }
          }
        }
      }`,
      people.emma.cookie,
      {},
      { id, change },
    );
  const day = { year: 1043, month: 9, day: 8 };
  const isle = { name: 'La isla' };
  const sides = [
    {
      name: 'Aliados',
      won: true,
      members: [
        { name: 'Roma', slug: 'rome' },
        { ...isle, joined: day },
      ],
    },
    { name: 'Eje', won: false, members: [{ ...isle, withdrew: day }] },
  ];
  const war = {
    ...{ kind: 'WAR', name: 'Guerra de la isla', holds: true, approximate: false },
    ...{ first: { year: 1039, month: 9 }, last: { year: 1045 }, calendar: 'JULIAN' },
    ...{ result: 'Victoria aliada', source: draft.source, sides },
  };
  const { id, ...saved } = (await send(war)).data.saveWarChange;
  const stays = { slug: null, joined: null, withdrew: null };
  expect(saved).toEqual({
    ...{ slug: null, name: 'Guerra de la isla', from: 1039, to: 1045, warKind: 'WAR' },
    ...{ warName: 'Guerra de la isla', warEnglishName: null, holds: true, calendar: 'JULIAN' },
    ...{ approximate: false, result: 'Victoria aliada', parentSlug: null, parentName: null },
    ...{ first: { year: 1039, month: 9 }, last: { year: 1045, month: null } },
    sides: [
      {
        ...{ name: 'Aliados', won: true },
        members: [
          { ...stays, name: 'Roma', slug: 'rome' },
          { ...stays, ...isle, joined: day },
        ],
      },
      { name: 'Eje', won: false, members: [{ ...stays, ...isle, withdrew: day }] },
    ],
  });
  const member = (changed: object) => ({
    sides: [sides[0], { ...sides[1], members: [{ ...isle, ...changed }] }],
  });
  for (const wrong of [
    { sides: sides.slice(1) },
    { sides: [sides[0], { ...sides[1], members: [] }] },
    { last: { year: 1038 } },
    { parent: 'nowhere' },
    member({ joined: { year: 1038 } }),
    member({ withdrew: { year: 1046 } }),
    member({ joined: { year: 1042 }, withdrew: { year: 1041 } }),
    member({ slug: 'rome-city' }),
    member({ name: '' }),
  ]) {
    expect(code(await send({ ...war, ...wrong }))).toBe('BAD_INPUT');
  }
  expect((await send(war, id)).data.saveWarChange.sides).toEqual(saved.sides);

  // The worker does this, with another one that is part of it.
  await step('emma', id, 'SUBMIT');
  await step('admin', id, 'PUBLISH');
  const part = '00000000-0000-4000-8000-0000000000f1';
  await sql`
    INSERT INTO war_version (id, war_id, slug, kind, name_es, valid, dated, calendar, parent_id,
      layer, current, holds, change_id)
    SELECT w.id, w.id, w.slug, 'war', w.slug, valid, dated, calendar, parent, 1, true, true, change_id
    FROM change_war, LATERAL (VALUES (change_id, 'isle-war', NULL::uuid), (${part}::uuid, 'isle-part', change_id))
      AS w (id, slug, parent)
    WHERE change_id = ${id}
  `.execute(panel.database);
  const { data } = await panel.ask(
    '{ wars { slug parentSlug } war(slug: "isle-part") { parentName first { year } } }',
  );
  expect(data).toEqual({
    wars: [
      { slug: 'isle-part', parentSlug: 'isle-war' },
      { slug: 'isle-war', parentSlug: null },
    ],
    war: { parentName: 'isle-war', first: { year: 1039 } },
  });
  for (const parent of ['isle-part', 'isle-war']) {
    expect(code(await send({ ...war, slug: 'isle-war', parent }))).toBe('BAD_INPUT');
  }
  const inside = (await send({ ...war, parent: 'isle-part' })).data.saveWarChange;
  expect(inside).toMatchObject({ slug: null, parentSlug: 'isle-part' });

  // Its campaigns know a side by its id, so an edit has to keep the ones that there are.
  const [allies, axis] = (
    await panel.ask(
      'query ($id: ID!) { proposedChange(id: $id) { ... on WarChange { sides { id name } } } }',
      people.emma.cookie,
      {},
      { id },
    )
  ).data.proposedChange.sides;
  const known = [
    { ...sides[1], id: axis.id },
    { ...sides[0], id: allies.id },
  ];
  await sql`
    INSERT INTO war_side (version_id, position, side_id, name, won)
    SELECT change_id, position, side_id, name, won FROM change_war_side WHERE change_id = ${id}
  `.execute(panel.database);
  const swapped = (await send({ ...war, slug: 'isle-war', sides: known })).data.saveWarChange;
  const { rows } = await sql`
    SELECT side_id AS id FROM change_war_side WHERE change_id = ${swapped.id} ORDER BY position
  `.execute(panel.database);
  expect(rows).toEqual([{ id: axis.id }, { id: allies.id }]);
  const twice = known.map((side) => ({ ...side, id: axis.id }));
  expect(code(await send({ ...war, sides: twice }))).toBe('BAD_INPUT');

  // A battle says its war.
  const battle = await panel.ask(
    `mutation ($change: EventChangeInput!) {
      saveEventChange(change: $change) { ... on EventChange { ofWarSlug ofWarName } }
    }`,
    people.emma.cookie,
    {},
    {
      change: {
        ...{ kind: 'BATTLE', name: 'Batalla', holds: true, first: { year: 1040 }, war: 'isle-war' },
        ...{ approximate: false, calendar: 'JULIAN', longitude: 1, latitude: 1, participants: [] },
        source: draft.source,
      },
    },
  );
  expect(battle.data.saveEventChange).toEqual({ ofWarSlug: 'isle-war', ofWarName: 'isle-war' });

  await keepsCampaigns(allies);
});

/** Of a side of the war on the isle, which is on the map. */
async function keepsCampaigns(side: { id: string; name: string }) {
  const send = (change: object, id?: string) =>
    panel.ask(
      `mutation ($id: ID, $change: CampaignChangeInput!) {
        saveCampaignChange(id: $id, change: $change) {
          id slug name from to
          ... on CampaignChange {
            campaignName holds ofWarSlug sideId sideName leaders result
            first { year month } last { year month }
            movements {
              name line departed { year month day } arrived { year month day }
              source { title url locator }
            }
            events { slug }
          }
        }
      }`,
      people.emma.cookie,
      {},
      { id, change },
    );
  const line = {
    type: 'LineString',
    coordinates: [
      [1, 1],
      [2, 2],
    ],
  };
  const may = { year: 1043, month: 5, day: null };
  const june = { year: 1043, month: 6, day: 3 };
  const letters = { title: 'Letters', url: null, locator: '7' };
  const campaign = {
    ...{ name: 'Desembarco en la isla', holds: true, approximate: false, calendar: 'JULIAN' },
    ...{ first: { year: 1043 }, last: { year: 1044 }, war: 'isle-war', side: side.id },
    ...{ leaders: 'Ana', source: draft.source, events: [] as string[] },
    movements: [
      { line, departed: may },
      { name: 'Asalto', line, departed: may, arrived: june, source: letters },
    ],
  };
  const { id, ...saved } = (await send(campaign)).data.saveCampaignChange;
  expect(saved).toEqual({
    ...{ slug: null, name: 'Desembarco en la isla', from: 1043, to: 1044 },
    ...{ campaignName: 'Desembarco en la isla', holds: true, ofWarSlug: 'isle-war' },
    ...{ sideId: side.id, sideName: side.name, leaders: 'Ana', result: null, events: [] },
    ...{ first: { year: 1043, month: null }, last: { year: 1044, month: null } },
    movements: [
      { name: null, line, departed: may, arrived: may, source: null },
      { name: 'Asalto', line, departed: may, arrived: june, source: letters },
    ],
  });
  const [first, second] = campaign.movements;
  for (const wrong of [
    { movements: [] },
    { movements: [second, first] },
    { movements: [{ line, departed: { year: 1045 } }] },
    { movements: [{ line: { type: 'Point' }, departed: may }] },
    { side: null },
    { side: people.emma.id },
    { war: 'nowhere' },
    { war: null },
    { events: ['nowhere'] },
    { slug: 'nowhere' },
  ]) {
    expect(code(await send({ ...campaign, ...wrong }))).toBe('BAD_INPUT');
  }
  const alone = { ...campaign, war: null, side: null, army: 'Los de Ana' };
  expect((await send(alone, id)).data.saveCampaignChange).toMatchObject({
    ...{ id, ofWarSlug: null, sideId: null, sideName: 'Los de Ana' },
  });

  // The worker does this, with a battle.
  const battle = '00000000-0000-4000-8000-0000000000b1';
  await send(campaign, id);
  await step('emma', id, 'SUBMIT');
  await step('admin', id, 'PUBLISH');
  await sql`
    INSERT INTO event_version (id, event_id, slug, kind, name_es, valid, dated, calendar, location,
      layer, current, holds, change_id)
    SELECT change_id, ${battle}::uuid, 'isle-battle', 'battle', 'Batalla de la isla', valid, dated,
      calendar, ST_SetSRID(ST_Point(1, 1), 4326), 1, true, true, change_id
    FROM change_campaign WHERE change_id = ${id}
  `.execute(panel.database);
  await sql`
    INSERT INTO campaign_version (id, campaign_id, slug, name_es, valid, dated, calendar, war_id,
      side_id, side_name, layer, current, holds, change_id)
    SELECT change_id, change_id, 'isle-landing', name_es, valid, dated, calendar, war_id, side_id,
      'Antes', 1, true, true, change_id
    FROM change_campaign WHERE change_id = ${id}
  `.execute(panel.database);
  await sql`
    INSERT INTO campaign_movement (version_id, position, geom, departed, arrived, source_title, locator)
    SELECT change_id, position, geom, departed, arrived, 'Annals', ''
    FROM change_campaign_movement WHERE change_id = ${id}
  `.execute(panel.database);
  await sql`INSERT INTO campaign_event VALUES (${id}, ${battle})`.execute(panel.database);
  const { data } = await panel.ask(`{
    campaigns { slug }
    campaign(slug: "isle-landing") {
      sideName ofWarSlug movements { line source { title } } events { slug name first { year } }
    }
  }`);
  expect(data).toEqual({
    campaigns: [{ slug: 'isle-landing' }],
    campaign: {
      // As the war calls it now.
      ...{ sideName: side.name, ofWarSlug: 'isle-war' },
      movements: Array(2).fill({ line, source: { title: 'Annals' } }),
      events: [{ slug: 'isle-battle', name: 'Batalla de la isla', first: { year: 1043 } }],
    },
  });
  const again = { ...campaign, slug: 'isle-landing', events: ['isle-battle', 'isle-battle'] };
  expect((await send(again)).data.saveCampaignChange).toMatchObject({
    ...{ slug: 'isle-landing', events: [{ slug: 'isle-battle' }] },
  });
}

it('keeps the stages of a state', async () => {
  const send = (stages: object[], id?: string) =>
    panel.ask(
      `mutation ($id: ID, $change: StagesChangeInput!) {
        saveStagesChange(id: $id, change: $change) {
          id slug from to ... on StagesChange { stages { name from to parent description } }
        }
      }`,
      people.emma.cookie,
      {},
      { id, change: { slug: 'rome', source: draft.source, stages } },
    );
  const empire = { name: 'Imperio', englishName: 'Empire', from: -26, to: 100 };
  const description = 'Augustus says that he gives the Republic back.';
  const early = {
    name: 'Principado',
    englishName: 'Principate',
    from: -26,
    to: 50,
    parent: 0,
    description,
  };
  const { id, ...saved } = (await send([empire, early])).data.saveStagesChange;
  expect(saved).toEqual({
    ...{ slug: 'rome', from: -26, to: 100 },
    stages: [
      { name: 'Imperio', from: -26, to: 100, parent: null, description: null },
      { name: 'Principado', from: -26, to: 50, parent: 0, description },
    ],
  });
  expect(code(await send([empire, { ...early, parent: null }]))).toBe('BAD_INPUT');
  // Taking all of them away has the years of the state.
  const none = (await send([], id)).data.saveStagesChange;
  expect(none).toEqual({ id, slug: 'rome', from: -26, to: 100, stages: [] });

  // The worker does this.
  await sql`
    WITH origin AS (
      INSERT INTO source (id, code, title, version, url, license, attribution)
      VALUES (gen_random_uuid(), 'atlas', 'Atlas', '', '', '', '') RETURNING id
    ), version AS (
      INSERT INTO stage_version VALUES (${id}, ${ROME}, 1, true, ${id}) RETURNING id
    )
    INSERT INTO stage
    SELECT version.id, 0, NULL, 'Imperio', 'Empire', '[0027-01-01 BC,0101-01-01)', origin.id, 'p. 1'
    FROM origin, version
  `.execute(panel.database);
  const { data } = await panel.ask(
    '{ entity(slug: "rome") { stages { name from to parent citation { title locator } } } }',
  );
  expect(data.entity.stages).toEqual([
    {
      ...{ name: 'Imperio', from: -26, to: 100, parent: null },
      citation: { title: 'Atlas', locator: 'p. 1' },
    },
  ]);
});
