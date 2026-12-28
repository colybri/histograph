import { randomUUID } from 'node:crypto';
import { toPostgresRange } from '@histograph/domain';
import { sql } from 'kysely';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { code, type Panel, startPanel } from './panel.ts';

let panel: Panel;
const people = {} as Record<'admin' | 'emma' | 'hugo' | 'reader', { id: string; cookie: string }>;
const ids: Record<string, string> = {};

type Box = [number, number, number, number];
/** One of the map, with a square for each of its periods. */
async function add(
  slug: string,
  kind: 'polity' | 'region',
  periods: { box: Box; from: number; to: number; composed?: boolean }[],
) {
  const id = randomUUID();
  ids[slug] = id;
  await panel.database
    .insertInto('entity')
    .values({ id, kind, slug, status: 'published' })
    .execute();
  await panel.database
    .insertInto('name_version')
    .values({ entity_id: id, lang: 'es', name: slug })
    .execute();
  for (const { box, from, to, composed = false } of periods) {
    await sql`
      INSERT INTO territory_version (entity_id, valid, geom, border_precision, composed, status)
      SELECT ${id}, ${toPostgresRange(from, to)}::daterange,
        ST_Multi(ST_MakeEnvelope(${sql.join(box.map((side) => sql`${side}::float8`))}, 4326)),
        'approximate', ${composed}, 'published'
    `.execute(panel.database);
  }
}
const link = (subject: string, type: string, object: string, from = 1000, to = 1200) =>
  panel.database
    .insertInto('entity_relation')
    .values({
      ...{ subject_id: ids[subject] ?? '', object_id: ids[object] ?? '', type },
      valid: toPostgresRange(from, to),
    })
    .execute();

beforeAll(async () => {
  panel = await startPanel();
  people.admin = await panel.enter('grace', 'admin');
  people.emma = await panel.enter('emma', 'editor');
  people.hugo = await panel.enter('hugo', 'editor');
  people.reader = await panel.enter('rosa', 'reader');
  // The empire is the outline of its two members, and the region is a corner of the first one.
  await add('empire', 'polity', [{ box: [0, 0, 20, 10], from: 1000, to: 1200, composed: true }]);
  await add('west', 'polity', [{ box: [0, 0, 10, 10], from: 1000, to: 1200 }]);
  await add('middle', 'polity', [{ box: [10, 0, 20, 10], from: 1000, to: 1200 }]);
  await add('east', 'polity', [
    { box: [20, 0, 30, 10], from: 1000, to: 1120 },
    { box: [20, 0, 40, 10], from: 1121, to: 1200 },
  ]);
  await add('corner', 'region', [{ box: [6, 0, 10, 4], from: 1000, to: 1200 }]);
  await add('moor', 'region', []);
  await link('west', 'part_of', 'empire');
  await link('middle', 'part_of', 'empire');
  await link('corner', 'part_of', 'west');
});
afterAll(() => panel?.close());

const input = {
  ...{ region: 'corner', state: 'east', typeCode: 'part_of', from: 1100, to: 1150 },
  source: { title: 'An atlas', locator: 'p. 3' },
};
const transfer = async (who: keyof typeof people, changes: object = {}) =>
  panel.ask(
    `mutation ($transfer: RegionTransferInput!) {
      transferRegion(transfer: $transfer) { id name isTransfer status total drafts steps }
    }`,
    people[who].cookie,
    {},
    { transfer: { ...input, ...changes } },
  );
interface Listed {
  id: string;
  slug: string;
  from: number;
  to: number;
  areaKm2?: number;
  holds?: boolean;
  typeCode?: string;
  objectSlug?: string;
  mismatches?: object[];
}
const changesOf = async (batch: string): Promise<Listed[]> =>
  (
    await panel.ask(
      `{ proposedChanges(first: 20, batch: "${batch}") {
        id slug from to
        ... on RelationChange { typeCode holds objectSlug }
        ... on StateChange { areaKm2 mismatches { name problem from to } }
      } }`,
      people.emma.cookie,
    )
  ).data.proposedChanges;
const summary = ({ slug, from, to, typeCode, holds, objectSlug }: Listed) =>
  [slug, ...(typeCode ? [holds ? typeCode : `not ${typeCode}`, objectSlug] : []), from, to].join(
    ' ',
  );
/** Whether the borders of a change have a point. */
const has = async (change: Listed | undefined, x: number, y: number) =>
  (
    await sql<{ inside: boolean }>`
      SELECT ST_Intersects(geom, ST_SetSRID(ST_MakePoint(${x}, ${y}), 4326)) AS inside
      FROM change_territory WHERE change_id = ${change?.id}
    `.execute(panel.database)
  ).rows[0]?.inside;

it('prepares the links and the borders of a region that goes to another state', async () => {
  const { data } = await transfer('emma');
  expect(data.transferRegion).toMatchObject({
    ...{ name: 'corner → east', isTransfer: true, status: 'DONE', total: 6, drafts: 6 },
    steps: ['SUBMIT'],
  });
  const changes = await changesOf(data.transferRegion.id);
  expect(changes.map(summary)).toEqual([
    'corner not part_of west 1100 1150',
    'corner part_of east 1100 1150',
    'empire 1100 1150',
    'west 1100 1150',
    'east 1100 1120',
    'east 1121 1150',
  ]);
  const [, , empire, west, before, after] = changes;
  expect(await has(empire, 8, 2)).toBe(false);
  expect(await has(empire, 15, 2)).toBe(true);
  expect(await has(west, 8, 2)).toBe(false);
  expect(await has(west, 2, 2)).toBe(true);
  expect([await has(before, 8, 2), await has(before, 35, 2)]).toEqual([true, false]);
  expect([await has(after, 8, 2), await has(after, 35, 2)]).toEqual([true, true]);
  // The outline of an empire stays as one, also when someone corrects it.
  const { rows } = await sql<{ slug: string }>`
    SELECT slug FROM change_territory t JOIN change c ON c.id = change_id
    JOIN entity e ON e.id = entity_id WHERE t.composed
  `.execute(panel.database);
  expect(rows).toEqual([{ slug: 'empire' }]);
  // The links that go with them count, although they are not on the map yet.
  expect(changes.slice(2).map(({ mismatches }) => mismatches)).toEqual([[], [], [], []]);
});

it('leaves the empire as it is when the region goes to another of its members', async () => {
  const { data } = await transfer('emma', { state: 'middle' });
  expect((await changesOf(data.transferRegion.id)).map(summary)).toEqual([
    'corner not part_of west 1100 1150',
    'corner part_of middle 1100 1150',
    'west 1100 1150',
    'middle 1100 1150',
  ]);
});

it('does not end the other links when someone only holds it in fact', async () => {
  const { data } = await transfer('emma', { typeCode: 'region_held_by', from: 1130 });
  expect((await changesOf(data.transferRegion.id)).map(summary)).toEqual([
    'corner region_held_by east 1130 1150',
    'empire 1130 1150',
    'west 1130 1150',
    'east 1130 1150',
  ]);
});

const SAVE = `mutation ($id: ID, $change: StateChangeInput!) {
  saveStateChange(id: $id, change: $change) { mismatches { name problem from to } }
}`;
const draw = async (slug: string, [x, y, right, top]: Box, id?: string) => {
  const ring = [[x, y], [right, y], [right, top], [x, top], [x, y]]; // biome-ignore format: a ring
  const change = {
    ...{ slug, from: 1100, to: 1150, borderPrecision: 'MODERATE', source: input.source },
    borders: { type: 'MultiPolygon', coordinates: [[ring]] },
  };
  const { data } = await panel.ask(SAVE, people.emma.cookie, {}, { id, change });
  return data.saveStateChange.mismatches;
};

it('says when the borders do not match the regions', async () => {
  const years = { from: 1100, to: 1150 };
  // On the map, it still belongs to the first state.
  expect(await draw('west', [0, 0, 5, 10])).toEqual([
    { name: 'corner', problem: 'LEFT_OUT', ...years },
  ]);
  expect(await draw('east', [5, 0, 30, 10])).toEqual([
    { name: 'corner', problem: 'OF_ANOTHER', ...years },
  ]);
  expect(await draw('empire', [0, 0, 20, 10])).toEqual([]);
  expect(await draw('corner', [6, 0, 10, 4])).toEqual([]);
  expect(await draw('corner', [6, 0, 14, 4])).toEqual([
    { name: 'west', problem: 'LEFT_OUT', ...years },
  ]);

  // In a transfer it is the other way round.
  const changes = await changesOf((await transfer('emma')).data.transferRegion.id);
  const west = changes.find(({ slug }) => slug === 'west');
  expect(await draw('west', [0, 0, 10, 10], west?.id)).toEqual([
    { name: 'corner', problem: 'OF_ANOTHER', ...years },
  ]);
});

it('says which land a state would gain and lose', async () => {
  const query = `mutation ($id: ID, $change: StateChangeInput!) {
    saveStateChange(id: $id, change: $change) {
      now: landChange(year: 1100) { before gained lost gainedKm2 lostKm2 }
      later: landChange(year: 1130) { gainedKm2 lostKm2 }
      before: landChange(year: 900) { gainedKm2 }
    }
  }`;
  const land = async ([x, y, right, top]: Box) => {
    const ring = [[x, y], [right, y], [right, top], [x, top], [x, y]]; // biome-ignore format: a ring
    const change = {
      ...{ slug: 'east', from: 1100, to: 1150, borderPrecision: 'MODERATE', source: input.source },
      borders: { type: 'MultiPolygon', coordinates: [[ring]] },
    };
    return (await panel.ask(query, people.emma.cookie, {}, { change })).data.saveStateChange;
  };
  // On the map it goes from 20 to 30 degrees until 1120, and to 40 from then on.
  const { now, later, before } = await land([25, 0, 35, 10]);
  expect(now.before.coordinates).toHaveLength(1);
  expect(now.gained.type).toBe('MultiPolygon');
  expect(now.gainedKm2).toBeGreaterThan(600_000);
  expect(now.lostKm2).toBeCloseTo(now.gainedKm2, -3);
  expect(later.gainedKm2).toBe(0);
  expect(later.lostKm2).toBeCloseTo(2 * now.lostKm2, -3);
  expect(before).toBeNull();
  // The same land, but for what is rounded.
  expect((await land([20.000001, 0, 30, 10])).now).toMatchObject({ gained: null, lost: null });
});

it('goes to the map as a whole, and stops being listed without changes', async () => {
  const { id } = (await transfer('emma')).data.transferRegion;
  const step = async (who: keyof typeof people, name: string) =>
    panel.ask(
      `mutation { stepBatch(id: "${id}", step: ${name}) { drafts inReview published steps } }`,
      people[who].cookie,
    );
  expect(code(await step('hugo', 'SUBMIT'))).toBe('FORBIDDEN');
  expect((await step('emma', 'SUBMIT')).data.stepBatch).toEqual({
    ...{ drafts: 0, inReview: 6, published: 0, steps: [] },
  });
  expect(code(await step('emma', 'PUBLISH'))).toBe('FORBIDDEN');
  expect((await step('admin', 'PUBLISH')).data.stepBatch).toMatchObject({ published: 6 });
  expect((await step('admin', 'UNDO')).data.stepBatch).toMatchObject({ published: 0 });

  const other = (await transfer('emma')).data.transferRegion.id;
  const listed = async () =>
    (await panel.ask('{ batches { id } }', people.emma.cookie)).data.batches.map(
      (batch: { id: string }) => batch.id,
    );
  expect(await listed()).toContain(other);
  for (const change of await changesOf(other)) {
    await panel.ask(`mutation { deleteChange(id: "${change.id}") }`, people.emma.cookie);
  }
  expect(await listed()).not.toContain(other);
});

it('refuses what is not a transfer', async () => {
  expect(code(await transfer('reader'))).toBe('FORBIDDEN');
  expect(code(await transfer('emma', { region: 'west' }))).toBe('BAD_INPUT');
  expect(code(await transfer('emma', { typeCode: 'ally_of' }))).toBe('BAD_INPUT');
  expect(code(await transfer('emma', { from: 1160 }))).toBe('BAD_INPUT');
  expect(code(await transfer('emma', { state: 'west' }))).toBe('SAME_STATE');
  expect(code(await transfer('emma', { region: 'moor' }))).toBe('REGION_NOT_DRAWN');
});
