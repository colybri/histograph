import { randomUUID } from 'node:crypto';
import { toPostgresRange } from '@histograph/domain';
import { sql } from 'kysely';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { code, type Panel, startPanel } from './panel.ts';

let panel: Panel;
const people = {} as Record<'admin' | 'emma', { id: string; cookie: string }>;

async function add(slug: string, name: string, from: number, to: number, kind = 'polity') {
  const id = randomUUID();
  await panel.database
    .insertInto('entity')
    .values({ id, kind, slug, status: 'published' })
    .execute();
  await panel.database
    .insertInto('name_version')
    .values({ entity_id: id, lang: 'es', name })
    .execute();
  await sql`
    INSERT INTO territory_version (entity_id, valid, geom, border_precision, status)
    SELECT ${id}, ${toPostgresRange(from, to)}::daterange,
      ST_Multi(ST_MakeEnvelope(0, 0, 1, 1, 4326)), 'approximate', 'published'
  `.execute(panel.database);
}

beforeAll(async () => {
  panel = await startPanel();
  people.admin = await panel.enter('grace', 'admin');
  people.emma = await panel.enter('emma', 'editor');
  await add('kingdom', 'Reino', 1, 100);
  await add('republic', 'República', 101, 200);
  await add('empire', 'Imperio', 191, 300);
  await add('county', 'Condado', 1, 100, 'region');
});
afterAll(() => panel?.close());

const source = { title: 'An atlas', locator: '' };
const merge = (state: string, others: string[]) =>
  panel.ask(
    'mutation ($merge: StateMergeInput!) { mergeStates(merge: $merge) { id name kind total } }',
    people.emma.cookie,
    {},
    { merge: { state, others, source } },
  );
const step = (id: string, name: string, of: 'stepBatch' | 'stepChange' = 'stepBatch') =>
  panel.ask(`mutation { ${of}(id: "${id}", step: ${name}) { id } }`, people.admin.cookie);

it('prepares the merges, and the stages with the names of the states', async () => {
  const { data } = await merge('empire', ['kingdom', 'republic', 'kingdom']);
  expect(data.mergeStates).toMatchObject({
    ...{ name: 'Reino, República → Imperio', kind: 'MERGE', total: 3 },
  });
  const { proposedChanges } = (
    await panel.ask(
      `{ proposedChanges(batch: "${data.mergeStates.id}") {
        slug from to
        ... on MergeChange { intoSlug intoName }
        ... on StagesChange { stages { name from to } }
      } }`,
      people.emma.cookie,
    )
  ).data;
  const into = { intoSlug: 'empire', intoName: 'Imperio' };
  expect(proposedChanges).toEqual([
    { slug: 'kingdom', from: 1, to: 100, ...into },
    { slug: 'republic', from: 101, to: 200, ...into },
    {
      ...{ slug: 'empire', from: 1, to: 300 },
      stages: [
        { name: 'Reino', from: 1, to: 100 },
        { name: 'República', from: 101, to: 190 },
        { name: 'Imperio', from: 191, to: 300 },
      ],
    },
  ]);
});

it('refuses to merge what is not another state', async () => {
  expect(code(await merge('empire', []))).toBe('BAD_INPUT');
  expect(code(await merge('empire', ['republic', 'empire']))).toBe('BAD_INPUT');
  expect(code(await merge('empire', ['county']))).toBe('BAD_INPUT');
  const change = { slug: 'county', into: 'empire', source };
  const answer = await panel.ask(
    'mutation ($change: MergeChangeInput!) { saveMergeChange(change: $change) { id } }',
    people.emma.cookie,
    {},
    { change },
  );
  expect(code(answer)).toBe('BAD_INPUT');
});

it('does not touch what a merge took until it is undone', async () => {
  const saved = await panel.ask(
    `mutation ($change: NameChangeInput!) { saveNameChange(change: $change) { id } }`,
    people.emma.cookie,
    {},
    { change: { slug: 'republic', from: 101, to: 200, name: 'Otra', source } },
  );
  const { id } = saved.data.saveNameChange;
  await step(id, 'SUBMIT', 'stepChange');

  const first = (await merge('empire', ['republic'])).data.mergeStates.id;
  const second = (await merge('kingdom', ['empire'])).data.mergeStates.id;
  for (const batch of [first, second]) await step(batch, 'SUBMIT');
  expect(code(await step(first, 'PUBLISH'))).toBeUndefined();
  expect(code(await step(id, 'PUBLISH', 'stepChange'))).toBe('NOT_ON_MAP');
  expect(code(await step(second, 'PUBLISH'))).toBeUndefined();
  // The second one took what the first one had put together.
  expect(code(await step(first, 'UNDO'))).toBe('IN_USE');
  expect(code(await step(second, 'UNDO'))).toBeUndefined();
  expect(code(await step(first, 'UNDO'))).toBeUndefined();
  expect(code(await step(id, 'PUBLISH', 'stepChange'))).toBeUndefined();
});

it('leads from the address of one that was merged to the one that took it', async () => {
  const idOf = sql`(SELECT id FROM entity WHERE slug = 'empire')`;
  await sql`
    UPDATE entity SET status = 'merged', merged_into = ${idOf} WHERE slug = 'republic'
  `.execute(panel.database);
  const { data } = await panel.ask('{ entity(slug: "republic") { slug } }');
  expect(data.entity).toEqual({ slug: 'empire' });
  await sql`
    UPDATE entity SET status = 'published', merged_into = NULL WHERE slug = 'republic'
  `.execute(panel.database);
});
