import { createDatabase, type Database, migrate } from '@histograph/db';
import { startPostgis } from '@histograph/db/testing';
import { toEdtf, toPostgresDays, toPostgresRange } from '@histograph/domain';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { importOnce, needsUpdate, updateMap } from '../src/changes/update-map.ts';
import { type CitiesFile, type City, importCities } from '../src/import/cities.ts';
import { importCliopatria } from '../src/import/import-cliopatria.ts';
import { importSpanishNames } from '../src/import/names.ts';
import { buildCampaigns } from '../src/tiles/campaigns.ts';
import { buildCities } from '../src/tiles/cities.ts';
import { buildDisputes } from '../src/tiles/disputes.ts';
import { buildEvents } from '../src/tiles/events.ts';
import { buildPlaceNames } from '../src/tiles/place-names.ts';
import { buildRoutes } from '../src/tiles/routes.ts';
import type { Storage } from '../src/tiles/storage.ts';
import { prepareTerritories } from '../src/tiles/territories.ts';
import { buildWars } from '../src/tiles/wars.ts';
import { sourceFile } from './source-file.ts';

const source = (code: string) => ({
  ...{ code, title: code, version: '1', url: 'https://example.com' },
  ...{ license: 'CC0', attribution: code },
});
const city = (id: string, en: string, point: number[], changes: Partial<City> = {}): City => ({
  ...{ id, en, es: en, point, from: 1, to: 200, since: 'founded', evidence: id, prominence: 1 },
  ...changes,
});
const cities: CitiesFile = {
  sources: { wikidata: source('wikidata'), pleiades: source('pleiades') },
  cities: [
    city('Q10', 'West', [2, 5]),
    city('Q11', 'Middle', [8, 5]),
    city('Q12', 'East', [15, 5]),
    city('Q13', 'Enclave', [5, 5]),
  ],
  capitals: [{ city: 'Q11', state: 'Q1' }],
  // Something like the Vatican: inside the empire, but not of it.
  corrections: [
    {
      ...{ city: 'Q13', state: null, from: 1, to: 200 },
      ...{ source: source('wikidata'), locator: 'Q13' },
    },
  ],
};

let container: Awaited<ReturnType<typeof startPostgis>>;
let database: Database;
let author: string;
/** A map that nobody has published yet, so there are no tiles to build. */
const storage: Storage = { put: async () => {}, get: async () => undefined };

beforeAll(async () => {
  container = await startPostgis();
  database = createDatabase(container.getConnectionUri());
  await migrate(database);
  const { id } = await database
    .insertInto('member')
    .values({ name: 'Emma', email: 'emma@example.org', role: 'editor' })
    .returning('id')
    .executeTakeFirstOrThrow();
  author = id;
  // All that is south of the equator.
  await sql`INSERT INTO sea VALUES (ST_MakeEnvelope(-20, -20, 40, 0, 4326))`.execute(database);
});
afterAll(async () => {
  await database?.destroy();
  await container?.stop();
});

beforeEach(async () => {
  await sql`UPDATE change SET status = 'undone'`.execute(database);
  await updateMap(database, storage);
  await sql`DELETE FROM change`.execute(database);
  await sql`UPDATE map_update SET imported_at = NULL`.execute(database);
  await importOnce(database, importSources);
});

async function importSources(): Promise<void> {
  const states = sourceFile([
    { name: 'Empire', from: 1, to: 200, box: [0, 0, 10, 10], wikidata: 'Q1' },
    { name: 'Neighbour', from: 1, to: 200, box: [10, 0, 20, 10], wikidata: 'Q2' },
  ]);
  const rules = { groups: [], namesakes: [] };
  await importCliopatria(database, source('borders'), rules, [], states);
  const names = { source: source('names'), wikidata: {}, project: {} };
  await importSpanishNames(database, names);
  await importCities(database, cities);
}

let minute = 0;
async function publish(
  what: {
    entity?: string;
    name?: string;
    years?: [number, number];
    /** Of what is new. */
    text?: string;
  } & (
    | { box: [number, number, number, number]; region?: boolean }
    | { point: [number, number]; site?: boolean }
    | { type: string; object: string; holds?: boolean }
    | { es?: string; en?: string; general?: boolean }
    | { hue: number; shade: number }
    | { kind: 'polity' | 'region'; culture?: boolean }
    | { description: string | null }
    | { into: string }
  ),
): Promise<string> {
  const { entity, name = null, years = [1, 200], text = null } = what;
  const { id } = await database
    .insertInto('change')
    .values({
      author_id: author,
      entity_id: entity ? await idOf(entity) : null,
      ...{ new_name_es: name, new_name_en: name, new_wikidata_id: null },
      new_region: 'region' in what && what.region,
      new_site: 'site' in what && what.site,
      new_description: text,
      ...{ source_title: 'An atlas', source_url: null, locator: 'p. 1' },
      ...{ status: 'published', published_at: new Date(Date.UTC(2026, 0, 1, 0, minute++)) },
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  const valid = toPostgresRange(...years);
  if ('box' in what) {
    await sql`
      INSERT INTO change_territory (change_id, valid, geom, border_precision)
      SELECT ${id}, ${valid}::daterange, ST_Multi(ST_MakeEnvelope(
        ${what.box[0]}::float8, ${what.box[1]}::float8, ${what.box[2]}::float8, ${what.box[3]}::float8, 4326
      )), 'moderate'
    `.execute(database);
  } else if ('point' in what) {
    const location = `SRID=4326;POINT(${what.point.join(' ')})`;
    await database
      .insertInto('change_city')
      .values({ change_id: id, valid, location, since: 'recorded' })
      .execute();
  } else if ('into' in what) {
    await database
      .insertInto('change_merge')
      .values({ change_id: id, valid, into_id: await idOf(what.into) })
      .execute();
  } else if ('kind' in what) {
    await database
      .insertInto('change_kind')
      .values({ change_id: id, valid, kind: what.kind, is_culture: what.culture ?? false })
      .execute();
  } else if ('description' in what) {
    await database
      .insertInto('change_description')
      .values({ change_id: id, valid, description: what.description })
      .execute();
  } else if ('hue' in what) {
    const { hue, shade } = what;
    await database
      .insertInto('change_colour')
      .values({ change_id: id, valid, hue, shade })
      .execute();
  } else if (!('type' in what)) {
    const { es = null, en = null, general = false } = what;
    await database
      .insertInto('change_name')
      .values({ change_id: id, valid, name_es: es, name_en: en, is_general: general })
      .execute();
  } else {
    const { type, holds = true } = what;
    await database
      .insertInto('change_relation')
      .values({ change_id: id, type, object_id: await idOf(what.object), valid, holds })
      .execute();
  }
  return id;
}
async function idOf(slug: string): Promise<string> {
  const { id } = await database
    .selectFrom('entity')
    .select('id')
    .where('slug', '=', slug)
    .executeTakeFirstOrThrow();
  return id;
}
const descriptionOf = async (slug: string) =>
  (
    await database
      .selectFrom('entity')
      .select('description')
      .where('slug', '=', slug)
      .executeTakeFirstOrThrow()
  ).description;
async function undo(id: string): Promise<void> {
  await sql`UPDATE change SET status = 'undone' WHERE id = ${id}`.execute(database);
  await updateMap(database, storage);
}
const list = async (query: ReturnType<typeof sql>) =>
  ((await query.execute(database)).rows as { row: string }[]).map(({ row }) => row);
const years = sql`concat(extract(year FROM lower(valid)), '-', extract(year FROM upper(valid) - 1))`;

const drawn = (slug: string) =>
  list(sql`
    SELECT concat_ws(' ', ${years}, round(ST_XMin(geom)), round(ST_YMin(geom)), round(ST_XMax(geom)), round(ST_YMax(geom))) AS row
    FROM map_territory t JOIN entity e ON e.id = t.entity_id WHERE slug = ${slug} ORDER BY valid
  `);
const relations = (slug: string, type = 'located_in') =>
  list(sql`
    SELECT concat_ws(' ', o.slug, ${years}) AS row FROM map_relation r
    JOIN entity s ON s.id = subject_id JOIN entity o ON o.id = object_id
    WHERE s.slug = ${slug} AND type = ${type} ORDER BY valid
  `);
/** Everything that a change can touch, with its citations and without the ids of its rows. */
const everything = () =>
  list(sql`
    SELECT concat_ws('|', 'territory', entity_id, hypothesis, valid, shown, ST_AsText(geom), (
      SELECT string_agg(source_id || locator, ',' ORDER BY locator) FROM citation WHERE territory_version_id = t.id
    )) AS row FROM territory_version t
    UNION ALL
    SELECT concat_ws('|', type, subject_id, object_id, holds, valid, shown, attributes, (
      SELECT string_agg(source_id || locator, ',' ORDER BY locator) FROM citation WHERE entity_relation_id = r.id
    )) FROM entity_relation r
    UNION ALL
    SELECT concat_ws('|', 'city', entity_id, valid, since, ST_AsText(location), (
      SELECT string_agg(source_id || locator, ',' ORDER BY locator) FROM citation WHERE city_version_id = c.version_id
    )) FROM city c
    UNION ALL SELECT concat_ws('|', 'entity', id, slug, kind, is_culture, description, hue, shade) FROM entity
    UNION ALL SELECT concat_ws('|', 'name', entity_id, lang, name, valid) FROM entity_name
    UNION ALL SELECT concat_ws('|', 'source', id, title) FROM source
    ORDER BY 1
  `);
const problemOf = async (id: string) =>
  (
    await database
      .selectFrom('change')
      .select(['problem', 'applied_at'])
      .where('id', '=', id)
      .executeTakeFirstOrThrow()
  ).problem;

it('changes the borders of a state only in those years, and the state of the cities', async () => {
  expect(await relations('middle-city')).toEqual(['empire 1-200']);
  await publish({ entity: 'neighbour', box: [7, 0, 20, 10], years: [51, 100] });
  await publish({ entity: 'empire', box: [0, 0, 7, 10], years: [51, 100] });
  expect(await needsUpdate(database)).toBe(true);
  await updateMap(database, storage);
  expect(await needsUpdate(database)).toBe(false);

  expect(await drawn('empire')).toEqual(['1-50 0 0 10 10', '51-100 0 0 7 10', '101-200 0 0 10 10']);
  expect(await relations('west-city')).toEqual(['empire 1-200']);
  expect(await relations('middle-city')).toEqual([
    'empire 1-50',
    'neighbour 51-100',
    'empire 101-200',
  ]);
  expect(await relations('enclave-city')).toEqual([]);
  // Every piece has its source.
  const orphans = await list(sql`
    SELECT id::text AS row FROM entity_relation r
    WHERE NOT EXISTS (SELECT FROM citation WHERE entity_relation_id = r.id)
    UNION ALL SELECT id::text FROM territory_version t
    WHERE NOT EXISTS (SELECT FROM citation WHERE territory_version_id = t.id)
  `);
  expect(orphans).toEqual([]);
});

it('leaves a city without state when nobody else has its land', async () => {
  await publish({ entity: 'empire', box: [0, 0, 7, 10], years: [51, 100] });
  await updateMap(database, storage);
  expect(await relations('middle-city')).toEqual(['empire 1-50', 'empire 101-200']);
});

it('undoes any of them, and leaves everything else as it was', async () => {
  const before = await everything();
  const first = await publish({ entity: 'empire', box: [0, 0, 7, 10], years: [51, 100] });
  await publish({ entity: 'empire', box: [0, 0, 5, 10], years: [80, 120] });
  await publish({ entity: 'middle-city', point: [16, 5], years: [20, 200] });
  await publish({ entity: 'west-city', type: 'located_in', object: 'neighbour' });
  await updateMap(database, storage);
  expect(await drawn('empire')).toHaveLength(4);
  await undo(first);
  expect(await drawn('empire')).toEqual(['1-79 0 0 10 10', '80-120 0 0 5 10', '121-200 0 0 10 10']);
  expect(await relations('west-city')).toEqual(['neighbour 1-200']);

  await sql`UPDATE change SET status = 'undone'`.execute(database);
  await updateMap(database, storage);
  expect(await everything()).toEqual(before);
});

it('adds a state and a city, without the land that is sea', async () => {
  const state = await publish({ name: 'Nueva Atlántida', box: [30, -5, 35, 5], years: [1, 100] });
  const town = await publish({ name: 'Puerto', point: [32, 1], years: [50, 200] });
  await updateMap(database, storage);
  expect(await drawn('nueva-atlantida')).toEqual(['1-100 30 0 35 5']);
  expect(await relations('puerto-city')).toEqual(['nueva-atlantida 50-100']);
  const [port] = (await buildCities(database)).filter(([slug]) => slug === 'puerto-city');
  expect(port?.slice(0, 6)).toEqual(['puerto-city', 'Puerto', 32, 1, 50, 200]);
  // The change that adds something gives it its id, so that later ones can refer to it.
  expect(await idOf('nueva-atlantida')).toBe(state);
  expect(await idOf('puerto-city')).toBe(town);
});

it('moves a city, with its years and its state', async () => {
  await publish({ entity: 'middle-city', point: [16, 5], years: [20, 150] });
  await updateMap(database, storage);
  expect(await relations('middle-city')).toEqual(['neighbour 20-150']);
  expect(await relations('middle-city', 'capital_of')).toEqual(['empire 20-150']);
});

it('adds a site, which is not a city but has its state', async () => {
  await publish({ name: 'Mine', point: [5, 5], years: [50, 150], site: true, text: 'Of copper.' });
  await updateMap(database, storage);
  expect(await relations('mine-site')).toEqual(['empire 50-150']);
  const slugs = async (kind: 'city' | 'site') =>
    (await buildCities(database, kind)).map(([slug]) => slug);
  expect(await slugs('site')).toEqual(['mine-site']);
  expect(await slugs('city')).not.toContain('mine-site');
  expect(await descriptionOf('mine-site')).toBe('Of copper.');
});

it('describes a state, and gives back each description', async () => {
  const first = await publish({ entity: 'empire', description: 'A large one.' });
  const second = await publish({ entity: 'empire', description: null });
  await updateMap(database, storage);
  expect(await descriptionOf('empire')).toBeNull();
  await undo(second);
  expect(await descriptionOf('empire')).toBe('A large one.');
  await undo(first);
  expect(await descriptionOf('empire')).toBeNull();
});

it('says that a state is an archaeological culture, and takes it back', async () => {
  const isCulture = async () =>
    (
      await database
        .selectFrom('entity')
        .select('is_culture')
        .where('slug', '=', 'empire')
        .executeTakeFirstOrThrow()
    ).is_culture;
  const id = await publish({ entity: 'empire', kind: 'polity', culture: true });
  await updateMap(database, storage);
  expect(await isCulture()).toBe(true);
  await undo(id);
  expect(await isCulture()).toBe(false);
});

it('replaces the state of a city, and takes away a relation that did not exist', async () => {
  await publish({ entity: 'west-city', type: 'located_in', object: 'neighbour', years: [10, 20] });
  await publish({
    ...{ entity: 'middle-city', type: 'capital_of', object: 'empire', holds: false },
    years: [100, 200],
  });
  // What a person has said stays when the borders move later.
  await publish({ entity: 'empire', box: [0, 0, 11, 10] });
  await updateMap(database, storage);
  expect(await relations('west-city')).toEqual(['empire 1-9', 'neighbour 10-20', 'empire 21-200']);
  expect(await relations('middle-city', 'capital_of')).toEqual(['empire 1-99']);
});

it('takes a type that members added from any of its sides if it is the same from both', async () => {
  const kinds = { subject_kind: 'polity', object_kind: 'polity', custom: true };
  await database
    .insertInto('relation_type')
    .values([
      { ...kinds, code: 'traded_with', name: 'Con', inverse: 'Con', both_ways: true },
      { ...kinds, code: 'paid_to', name: 'Pagó a', inverse: 'Cobró de' },
    ])
    .onConflict((conflict) => conflict.doNothing())
    .execute();
  for (const type of ['traded_with', 'paid_to']) {
    await publish({ entity: 'empire', type, object: 'neighbour' });
    await publish({
      ...{ entity: 'neighbour', type, object: 'empire', holds: false },
      years: [100, 200],
    });
  }
  await updateMap(database, storage);
  expect(await relations('empire', 'traded_with')).toEqual(['neighbour 1-99']);
  expect(await relations('empire', 'paid_to')).toEqual(['neighbour 1-200']);
});

it('says why a change cannot be applied, and applies the rest', async () => {
  const sea = await publish({ entity: 'empire', box: [0, -9, 10, -1] });
  const late = await publish({ entity: 'empire', box: [0, 0, 5, 10], years: [500, 600] });
  const good = await publish({ entity: 'empire', box: [0, 0, 5, 10], years: [150, 600] });
  await updateMap(database, storage);
  expect(await problemOf(sea)).toBe('no_land');
  expect(await problemOf(late)).toBe('no_years');
  expect(await problemOf(good)).toBeNull();
  expect(await drawn('empire')).toEqual(['1-149 0 0 10 10', '150-200 0 0 5 10']);
  expect(await needsUpdate(database)).toBe(false);
});

it('keeps what later changes say about the same when an earlier one is undone', async () => {
  const wide = await publish({ entity: 'neighbour', box: [7, 0, 20, 10], years: [51, 100] });
  const later = await publish({ entity: 'neighbour', box: [6, 0, 20, 10], years: [80, 120] });
  const place = await publish({ entity: 'west-city', point: [3, 5], years: [10, 200] });
  await publish({ entity: 'west-city', point: [4, 5], years: [20, 200] });
  await updateMap(database, storage);
  expect(await relations('middle-city')).toEqual([
    'empire 1-50',
    'neighbour 51-120',
    'empire 121-200',
  ]);

  await undo(wide);
  expect(await drawn('neighbour')).toEqual([
    '1-79 10 0 20 10',
    '80-120 6 0 20 10',
    '121-200 10 0 20 10',
  ]);
  expect(await relations('middle-city')).toEqual([
    'empire 1-79',
    'neighbour 80-120',
    'empire 121-200',
  ]);
  await undo(place);
  expect(await relations('west-city')).toEqual(['empire 20-200']);

  // What one said and another covered was there all the time.
  await undo(later);
  expect(await drawn('neighbour')).toEqual(['1-200 10 0 20 10']);
});

it('does not give a city to a state that someone has denied to it', async () => {
  await publish({
    ...{ entity: 'middle-city', type: 'located_in', object: 'neighbour', holds: false },
    years: [60, 70],
  });
  await publish({ entity: 'neighbour', box: [7, 0, 20, 10], years: [51, 100] });
  await updateMap(database, storage);
  expect(await relations('middle-city')).toEqual([
    'empire 1-50',
    'neighbour 51-59',
    'empire 60-70',
    'neighbour 71-100',
    'empire 101-200',
  ]);
});

it('applies a change that was waiting for what another adds', async () => {
  const state = await publish({ name: 'Island', box: [30, 1, 35, 5] });
  await updateMap(database, storage);
  const [slug] = await list(sql`SELECT slug AS row FROM entity WHERE id = ${state}`);
  const member = await publish({ entity: 'empire', type: 'part_of', object: slug ?? '' });
  await sql`UPDATE change SET status = 'undone' WHERE id = ${state}`.execute(database);
  await updateMap(database, storage);
  expect(await problemOf(member)).toBe('no_entity');
  await sql`UPDATE change SET status = 'published' WHERE id = ${state}`.execute(database);
  await updateMap(database, storage);
  expect(await problemOf(member)).toBeNull();
  expect(await relations('empire', 'part_of')).toEqual(['island 1-200']);
});

it('imports the sources only once, and applies nothing until they are whole', async () => {
  await publish({ entity: 'empire', box: [0, 0, 7, 10] });
  await updateMap(database, storage);
  expect(await importOnce(database, importSources)).toBe(false);
  expect(await drawn('empire')).toEqual(['1-200 0 0 7 10']);

  await sql`UPDATE map_update SET imported_at = NULL, pending = true`.execute(database);
  expect(await needsUpdate(database)).toBe(false);
  const broken = importOnce(database, () => Promise.reject(new Error('No network')));
  await expect(broken).rejects.toThrow('No network');
  expect(await needsUpdate(database)).toBe(false);
});

const names = (slug: string, lang = 'es') =>
  list(sql`
    SELECT concat_ws(' ', name, ${years}) AS row FROM entity_name n
    JOIN entity e ON e.id = entity_id WHERE slug = ${slug} AND lang = ${lang} ORDER BY valid
  `);
/** What the map writes on a state, and its colour. */
const labels = (slug: string) =>
  database.connection().execute(async (connection) => {
    await prepareTerritories(connection, [{ from: 1, to: 200 }]);
    const { rows } = await sql<{ row: string }>`
      SELECT concat_ws(' ', name, from_year || '-' || to_year, hue, shade) AS row
      FROM tile_territory WHERE slug = ${slug} ORDER BY valid
    `.execute(connection);
    return rows.map(({ row }) => row);
  });

it('changes a name for a while, also on the map', async () => {
  const before = await everything();
  const { hue } = await colourOf('empire');
  const first = await publish({ entity: 'empire', es: 'Imperio' });
  await publish({ entity: 'empire', es: 'Reino', en: 'Kingdom', years: [51, 100] });
  await updateMap(database, storage);
  // It reaches both ends of its life, so it has no limits there.
  expect(await names('empire')).toEqual(['Imperio -50', 'Reino 51-100', 'Imperio 101-']);
  expect(await names('empire', 'en')).toEqual(['Empire -50', 'Kingdom 51-100', 'Empire 101-']);
  const map = [`Imperio 1-50 ${hue} 1`, `Reino 51-100 ${hue} 1`, `Imperio 101-200 ${hue} 1`];
  expect(await labels('empire')).toEqual(map);

  await undo(first);
  expect(await names('empire')).toEqual(['Reino 51-100']);
  await sql`UPDATE change SET status = 'undone'`.execute(database);
  await updateMap(database, storage);
  expect(await everything()).toEqual(before);
});

it('changes the name of a city', async () => {
  await publish({ entity: 'west-city', es: 'Oeste', years: [101, 200] });
  await updateMap(database, storage);
  const west = (await buildCities(database)).filter(([slug]) => slug === 'west-city');
  expect(west.map(([, name, , , from, to]) => [name, from, to])).toEqual([
    ['West', 1, 100],
    ['Oeste', 101, 200],
  ]);
});

it('locates the cities the same when many changes come together', async () => {
  const cities = () =>
    list(sql`
    SELECT concat_ws(' ', s.slug, o.slug, ${years}) AS row FROM map_relation r
    JOIN entity s ON s.id = subject_id JOIN entity o ON o.id = object_id
    WHERE type = 'located_in' ORDER BY s.slug, valid
  `);
  const before = await cities();
  const moved = () => publish({ entity: 'neighbour', box: [0, 0, 5, 10], years: [50, 80] });
  const alone = await moved();
  await updateMap(database, storage);
  const after = await cities();
  expect(after).not.toEqual(before);
  await undo(alone);

  await moved();
  for (let i = 0; i <= 50; i++) await publish({ entity: 'empire', hue: i % 12, shade: 0 });
  await updateMap(database, storage);
  expect(await cities()).toEqual(after);
  await sql`UPDATE change SET status = 'undone'`.execute(database);
  await updateMap(database, storage);
  expect(await cities()).toEqual(before);
});

it('gives a general name, which the map does not show', async () => {
  const before = await everything();
  const general = () =>
    list(sql`
      SELECT concat_ws(' ', name_of(id, 'es'), name_of(id, 'en')) AS row FROM entity
      WHERE slug = 'empire'
    `);
  const map = await labels('empire');
  const first = await publish({ entity: 'empire', es: 'Roma', en: 'Rome', general: true });
  const second = await publish({ entity: 'empire', es: 'La Roma', general: true });
  await updateMap(database, storage);
  expect(await general()).toEqual(['La Roma Rome']);
  expect(await labels('empire')).toEqual(map);
  // A name with years is only for the map.
  const late = await publish({ entity: 'empire', es: 'Imperio' });
  await updateMap(database, storage);
  expect(await general()).toEqual(['La Roma Rome']);
  await undo(second);
  expect(await general()).toEqual(['Roma Rome']);
  await undo(first);
  expect(await general()).toEqual(['Imperio Empire']);
  await undo(late);
  expect(await everything()).toEqual(before);
});

const colourOf = (slug: string) =>
  database
    .selectFrom('entity')
    .select(['hue', 'shade'])
    .where('slug', '=', slug)
    .executeTakeFirstOrThrow();

it('changes a colour, and gives back the one from before', async () => {
  const original = await colourOf('empire');
  const first = await publish({ entity: 'empire', hue: 7, shade: 2 });
  const second = await publish({ entity: 'empire', hue: 9, shade: 0 });
  await updateMap(database, storage);
  expect(await colourOf('empire')).toEqual({ hue: 9, shade: 0 });
  // Only a member of an empire shows its shade.
  expect(await labels('empire')).toEqual(['Empire 1-200 9 1']);
  await undo(first);
  expect(await colourOf('empire')).toEqual({ hue: 9, shade: 0 });
  await undo(second);
  expect(await colourOf('empire')).toEqual(original);
});

/** A change of a dispute with one party. Without `dispute`, it adds a new one. */
async function publishDispute(
  name: string,
  box: number[],
  {
    dispute,
    holds = true,
    years: of = [150, 200],
  }: {
    dispute?: string;
    holds?: boolean;
    years?: [number, number];
  } = {},
): Promise<string> {
  const { id } = await database
    .insertInto('change')
    .values({
      ...{ author_id: author, entity_id: dispute ?? null, new_wikidata_id: null },
      ...{ new_name_es: dispute ? null : name, new_name_en: dispute ? null : name },
      ...{ source_title: 'An atlas', source_url: null, locator: 'p. 1' },
      ...{ status: 'published', published_at: new Date(Date.UTC(2026, 0, 1, 0, minute++)) },
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  await sql`
    INSERT INTO change_dispute (change_id, name_es, name_en, valid, geom, holds)
    SELECT ${id}, ${name}, ${name}, ${toPostgresRange(...of)}::daterange, ST_Multi(ST_MakeEnvelope(
      ${box[0]}::float8, ${box[1]}::float8, ${box[2]}::float8, ${box[3]}::float8, 4326
    )), ${holds}
  `.execute(database);
  await database
    .insertInto('change_dispute_party')
    .values([
      {
        ...{ change_id: id, position: 0, role: 'controls', name: 'Imperio', valid: null },
        entity_id: await idOf('empire'),
      },
      {
        ...{ change_id: id, position: 1, role: 'claims', name: 'Rebeldes', entity_id: null },
        valid: toPostgresRange(160, 170),
      },
    ])
    .execute();
  return id;
}
const disputes = async () =>
  (await buildDisputes(database)).features.map(({ geometry, properties }) => {
    const points = geometry.coordinates.flat(2);
    const [xs, ys] = [points.map(([x]) => x), points.map(([, y]) => y)];
    const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    return { ...properties, box };
  });

it('adds a dispute, changes it, takes it away, and gives back each version', async () => {
  const added = await publishDispute('Valle', [0, -2, 2, 2], { years: [150, 300] });
  await updateMap(database, storage);
  // Without the sea, and until the end of the map.
  const first = {
    ...{ slug: 'valle', name: 'Valle', from: 150, to: 200, box: [0, 0, 2, 2] },
    ...{ source: 'An atlas', reference: null },
    parties: [
      { role: 'controls', name: 'Imperio', state: 'empire', from: 150, to: 200 },
      { role: 'claims', name: 'Rebeldes', state: null, from: 160, to: 170 },
    ],
  };
  expect(await disputes()).toEqual([first]);

  const changed = await publishDispute('Valle alto', [0, 0, 4, 4], { dispute: added });
  await updateMap(database, storage);
  expect(await disputes()).toMatchObject([
    { slug: 'valle', name: 'Valle alto', box: [0, 0, 4, 4] },
  ]);
  const removed = await publishDispute('Valle', [0, 0, 4, 4], { dispute: added, holds: false });
  await updateMap(database, storage);
  expect(await disputes()).toEqual([]);

  await undo(changed);
  expect(await disputes()).toEqual([]);
  await undo(removed);
  expect(await disputes()).toEqual([first]);
  await undo(added);
  expect(await disputes()).toEqual([]);
});

/** A change of a name used by a state. Without `placeName`, it adds a new one. */
async function publishPlaceName(
  name: string,
  usedBy: string,
  {
    placeName,
    kind = 'toponym',
    refersTo = null,
    holds = true,
    years: of = [150, 300],
  }: {
    placeName?: string;
    kind?: 'toponym' | 'ethnonym';
    refersTo?: string | null;
    holds?: boolean;
    years?: [number, number];
  } = {},
): Promise<string> {
  const { id } = await database
    .insertInto('change')
    .values({
      ...{ author_id: author, entity_id: placeName ?? null, new_wikidata_id: null },
      ...{ new_name_es: placeName ? null : name, new_name_en: null },
      ...{ source_title: 'A chronicle', source_url: null, locator: 'p. 2' },
      ...{ status: 'published', published_at: new Date(Date.UTC(2026, 0, 1, 0, minute++)) },
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  await database
    .insertInto('change_place_name')
    .values({
      ...{ change_id: id, kind, name_es: name, name_en: null, holds },
      ...{ valid: toPostgresRange(...of), location: 'SRID=4326;POINT(1.5 2.5)' },
      ...{ used_by_id: usedBy, refers_to_id: refersTo },
    })
    .execute();
  return id;
}

it('adds the name of a place, changes it, takes it away, and gives back each version', async () => {
  const before = await everything();
  const empire = await idOf('empire');
  const added = await publishPlaceName('Tierra Alta', empire);
  await updateMap(database, storage);
  // Until the end of the map.
  const first = {
    ...{ slug: 'tierra-alta', name: 'Tierra Alta', point: [1.5, 2.5], from: 150, to: 200 },
    ...{ usedBy: { slug: 'empire', name: 'Empire' }, refersTo: null },
    ...{ source: 'A chronicle', reference: null },
  };
  expect(await buildPlaceNames(database, 'toponym')).toEqual([first]);
  expect(await buildPlaceNames(database, 'ethnonym')).toEqual([]);

  // Two can be called the same.
  const twin = await publishPlaceName('Tierra Alta', empire, { kind: 'ethnonym' });
  const changed = await publishPlaceName('Tierra Baja', empire, { placeName: added });
  await updateMap(database, storage);
  expect(await buildPlaceNames(database, 'toponym')).toMatchObject([
    { slug: 'tierra-alta', name: 'Tierra Baja' },
  ]);
  expect(await buildPlaceNames(database, 'ethnonym')).toMatchObject([
    { slug: `tierra-alta-${twin.slice(0, 8)}`, name: 'Tierra Alta' },
  ]);
  const removed = await publishPlaceName('Tierra Baja', empire, {
    ...{ placeName: added, holds: false },
  });
  await updateMap(database, storage);
  expect(await buildPlaceNames(database, 'toponym')).toEqual([]);

  await undo(changed);
  expect(await buildPlaceNames(database, 'toponym')).toEqual([]);
  await undo(removed);
  expect(await buildPlaceNames(database, 'toponym')).toEqual([first]);
  await undo(added);
  await undo(twin);
  expect(await everything()).toEqual(before);
});

it('waits for the state that used a name', async () => {
  const missing = '00000000-0000-4000-8000-0000000000e1';
  const id = await publishPlaceName('Tierra Alta', missing);
  await updateMap(database, storage);
  expect(await problemOf(id)).toBe('no_entity');
  expect(await buildPlaceNames(database, 'toponym')).toEqual([]);
  await undo(id);
});

/** A change of a road with two legs, the second one only in some years. Without `route`, a new one. */
async function publishResource(
  title: string,
  cards: string[],
  { resource, holds = true }: { resource?: string; holds?: boolean } = {},
): Promise<string> {
  const { id } = await database
    .insertInto('change')
    .values({
      ...{ author_id: author, entity_id: resource ?? null, new_wikidata_id: null },
      ...{ new_name_es: resource ? null : title, new_name_en: null },
      ...{ source_title: 'Histograph', source_url: null, locator: '' },
      ...{ status: 'published', published_at: new Date(Date.UTC(2026, 0, 1, 0, minute++)) },
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  await database
    .insertInto('change_resource')
    .values({
      ...{ change_id: id, kind: 'video', title, holds, url: 'https://example.org' },
      ...{ minutes: 50, valid: toPostgresRange(1, 200) },
    })
    .execute();
  await database
    .insertInto('change_resource_entity')
    .values(cards.map((entity_id, position) => ({ change_id: id, position, entity_id })))
    .execute();
  return id;
}
const resources = async () =>
  (
    await sql<{ line: string }>`
      SELECT concat_ws('|', r.slug, title, minutes, (
        SELECT string_agg(e.slug, ',' ORDER BY position) FROM resource_entity
        JOIN entity e ON e.id = current_entity(entity_id) WHERE version_id = r.version_id
      )) AS line FROM resource r ORDER BY r.slug
    `.execute(database)
  ).rows.map(({ line }) => line);

it('adds a video to some cards, changes it, takes it away, and gives back each version', async () => {
  const before = await everything();
  const [empire, neighbour] = [await idOf('empire'), await idOf('neighbour')];
  const added = await publishResource('Los caminos', [empire]);
  await updateMap(database, storage);
  expect(await resources()).toEqual(['los-caminos|Los caminos|50|empire']);

  // It keeps its address.
  const changed = await publishResource('Las vías', [neighbour, empire], { resource: added });
  await updateMap(database, storage);
  expect(await resources()).toEqual(['los-caminos|Las vías|50|neighbour,empire']);
  const gone = await publishResource('Las vías', [empire], { resource: added, holds: false });
  await updateMap(database, storage);
  expect(await resources()).toEqual([]);

  await undo(gone);
  expect(await resources()).toEqual(['los-caminos|Las vías|50|neighbour,empire']);
  await undo(changed);
  expect(await resources()).toEqual(['los-caminos|Los caminos|50|empire']);
  const other = await publishResource('Los caminos', [neighbour]);
  await updateMap(database, storage);
  expect(await resources()).toEqual([
    'los-caminos|Los caminos|50|empire',
    `los-caminos-${other.slice(0, 8)}|Los caminos|50|neighbour`,
  ]);
  await undo(other);
  await undo(added);
  expect(await everything()).toEqual(before);
});

it('leaves a resource to the state that takes the place of its own', async () => {
  await publishResource('Los caminos', [await idOf('neighbour')]);
  const merge = await publish({ entity: 'neighbour', into: 'empire' });
  await updateMap(database, storage);
  expect(await resources()).toEqual(['los-caminos|Los caminos|50|empire']);
  await undo(merge);
  expect(await resources()).toEqual(['los-caminos|Los caminos|50|neighbour']);
});

const ofSea = {
  medium: 'sea' as const,
  certainty: 'known' as const,
  direction: 'forward' as const,
  importance: 3,
};
/** What a leg that does not advance says of a journey. */
const inUse = { branch: null, stage: null, trip: null, source: null };
async function publishRoute(
  name: string,
  state: string,
  {
    route,
    holds = true,
    years: of = [150, 300],
  }: Partial<Record<'route', string>> & {
    holds?: boolean;
    years?: [number, number];
  } = {},
): Promise<string> {
  const { id } = await database
    .insertInto('change')
    .values({
      ...{ author_id: author, entity_id: route ?? null, new_wikidata_id: null },
      ...{ new_name_es: route ? null : name, new_name_en: null },
      ...{ source_title: 'An itinerary', source_url: null, locator: 'p. 3' },
      ...{ status: 'published', published_at: new Date(Date.UTC(2026, 0, 1, 0, minute++)) },
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  await database
    .insertInto('change_route')
    .values({
      ...{ change_id: id, kind: 'road', name_es: name, name_en: null, holds },
      ...{ subtype: 'paved_road', other_kinds: ['trade'] },
      ...{ description: 'Por la costa.', resource: 'Sal' },
      valid: toPostgresRange(...of),
    })
    .execute();
  await database
    .insertInto('change_route_leg')
    .values(
      [
        { geom: 'SRID=4326;LINESTRING(1 1, 2 2, 5 2)', valid: null },
        { geom: 'SRID=4326;LINESTRING(5 2, 8 4)', valid: toPostgresRange(160, 170), ...ofSea },
        // After the end of the map.
        { geom: 'SRID=4326;LINESTRING(8 4, 9 9)', valid: toPostgresRange(250, 260) },
      ].map((leg, position) => ({ change_id: id, position, ...leg })),
    )
    .execute();
  await database
    .insertInto('change_route_state')
    .values({ change_id: id, position: 0, entity_id: state, valid: null })
    .execute();
  return id;
}

it('adds a road, changes it, takes it away, and gives back each version', async () => {
  const before = await everything();
  const empire = await idOf('empire');
  const added = await publishRoute('Vía Alta', empire);
  await updateMap(database, storage);
  const line = [
    [1, 1],
    [2, 2],
    [5, 2],
  ];
  const first = {
    ...{ slug: 'via-alta', name: 'Vía Alta', kind: 'road', from: 150, to: 200 },
    ...{ subtype: 'Calzada', otherKinds: ['trade'] },
    // From a program of before the goods, which only says the main one.
    ...{ description: 'Por la costa.', goods: [{ name: 'Sal', direction: 'none', leg: null }] },
    ...{ figures: [], causes: [], parent: null, war: null },
    ...{ journey: false, calendar: 'gregorian', stops: [] },
    legs: [
      {
        ...inUse,
        ...{ line, from: 150, to: 200, medium: 'land', certainty: 'approximate' },
        ...{ direction: 'none', importance: 2 },
      },
      {
        line: [
          [5, 2],
          [8, 4],
        ],
        from: 160,
        to: 170,
        ...ofSea,
        ...inUse,
      },
    ],
    states: [{ slug: 'empire', name: 'Empire', role: null, from: 150, to: 200 }],
    ...{ source: 'An itinerary', reference: null },
  };
  expect(await buildRoutes(database)).toEqual([first]);

  const changed = await publishRoute('Vía Baja', empire, { route: added });
  await updateMap(database, storage);
  expect(await buildRoutes(database)).toMatchObject([{ slug: 'via-alta', name: 'Vía Baja' }]);
  const removed = await publishRoute('Vía Baja', empire, { route: added, holds: false });
  await updateMap(database, storage);
  expect(await buildRoutes(database)).toEqual([]);

  await undo(changed);
  expect(await buildRoutes(database)).toEqual([]);
  await undo(removed);
  expect(await buildRoutes(database)).toEqual([first]);
  await undo(added);
  expect(await everything()).toEqual(before);
});

it('gives the days of a journey, its stops, and who made it', async () => {
  const before = await everything();
  const id = await publishRoute('Viaje', await idOf('empire'), { years: [150, 160] });
  const of = (table: 'change_route_leg' | 'change_route_state') =>
    database.deleteFrom(table).where('change_id', '=', id).execute();
  await of('change_route_leg');
  await of('change_route_state');
  await database
    .updateTable('change_route')
    .set({ journey: true, calendar: 'julian' })
    .where('change_id', '=', id)
    .execute();
  await database
    .insertInto('change_route_leg')
    .values([
      {
        ...{ change_id: id, position: 0, geom: 'SRID=4326;LINESTRING(1 1, 2 2)', ...ofSea },
        ...{ valid: toPostgresRange(150, 151), departed: '0150-09-20', arrived: '0151-01' },
        ...{ branch: 'La flota', stage: 'Ida', source_title: 'A log', locator: 'f. 3' },
      },
    ])
    .execute();
  await database
    .insertInto('change_route_state')
    .values({ change_id: id, position: 0, name: 'Elcano', role: 'travelled', valid: null })
    .execute();
  await database
    .insertInto('change_route_stop')
    .values([
      {
        ...{ change_id: id, position: 0, role: 'origin', name: 'El puerto', dated: '0150-09-20' },
        location: 'SRID=4326;POINT(1 1)',
      },
    ])
    .execute();
  await updateMap(database, storage);
  const date = (year: number, month: number, day: number | null) => ({ year, month, day });
  expect(await buildRoutes(database)).toMatchObject([
    {
      ...{ slug: 'viaje', journey: true, calendar: 'julian' },
      legs: [
        {
          ...{ from: 150, to: 151, branch: 'La flota', stage: 'Ida' },
          source: { title: 'A log', url: null, locator: 'f. 3' },
          trip: { departed: date(150, 9, 20), arrived: date(151, 1, null) },
        },
      ],
      states: [{ slug: null, name: 'Elcano', role: 'travelled', from: 150, to: 160 }],
      stops: [
        {
          ...{ role: 'origin', slug: null, name: 'El puerto', point: [1, 1] },
          date: date(150, 9, 20),
        },
      ],
    },
  ]);
  await undo(id);
  expect(await everything()).toEqual(before);
});

it('gives the goods and the figures of a route, and the larger one while it is on the map', async () => {
  const empire = await idOf('empire');
  const larger = await publishRoute('Los caminos del norte', empire);
  const id = await publishRoute('Camino', empire, { years: [150, 160] });
  await database
    .updateTable('change_route')
    .set({ parent_id: larger, causes: ['war', 'climatic'] })
    .where('change_id', '=', id)
    .execute();
  // Only the second leg is left, which then has another place in the file.
  await database
    .deleteFrom('change_route_leg')
    .where('change_id', '=', id)
    .where('position', '=', 0)
    .execute();
  await database
    .updateTable('change_route_leg')
    .set({ valid: null })
    .where('change_id', '=', id)
    .where('position', '=', 1)
    .execute();
  await database
    .insertInto('change_route_good')
    .values(
      [1, 2, null].map((leg, position) => ({
        ...{ change_id: id, position, name: `Oro ${position}`, direction: 'forward' as const, leg },
      })),
    )
    .execute();
  await database
    .insertInto('change_route_figure')
    .values({
      ...{ change_id: id, position: 0, quantity: 1200.5, unit: 'personas', valid: null },
      ...{ source_title: 'A log', source_url: null, locator: 'f. 3' },
    })
    .execute();
  await updateMap(database, storage);
  const road = async () => (await buildRoutes(database)).find(({ slug }) => slug === 'camino');
  const good = (place: number, leg: number | null) => ({
    ...{ name: `Oro ${place}`, direction: 'forward', leg },
  });
  expect(await road()).toMatchObject({
    ...{ parent: 'los-caminos-del-norte', causes: ['war', 'climatic'], war: null },
    goods: [good(0, 0), good(1, null), good(2, null)],
    figures: [
      {
        ...{ quantity: 1200.5, unit: 'personas', from: 150, to: 160 },
        source: { title: 'A log', url: null, locator: 'f. 3' },
      },
    ],
  });
  await undo(larger);
  expect(await road()).toMatchObject({ parent: null });
  await undo(id);
});

it('waits for the state of a road', async () => {
  const id = await publishRoute('Vía Alta', '00000000-0000-4000-8000-0000000000e1');
  await updateMap(database, storage);
  expect(await problemOf(id)).toBe('no_entity');
  expect(await buildRoutes(database)).toEqual([]);
  await undo(id);
});

/** A change of a battle in 100, on a day of the Julian calendar. Without `event`, a new one. */
async function publishEvent(
  name: string,
  {
    event,
    holds = true,
    year = 100,
    place = null,
    war = null,
    siege = null,
  }: {
    event?: string;
    holds?: boolean;
    year?: number;
    place?: string | null;
    war?: string | null;
    /** The one that it was part of. Or true for a siege. */
    siege?: string | true | null;
  } = {},
): Promise<string> {
  const { id } = await database
    .insertInto('change')
    .values({
      ...{ author_id: author, entity_id: event ?? null, new_wikidata_id: null },
      ...{ new_name_es: event ? null : name, new_name_en: null },
      ...{ source_title: 'Annals', source_url: null, locator: 'p. 4' },
      ...{ status: 'published', published_at: new Date(Date.UTC(2026, 0, 1, 0, minute++)) },
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  const date = { year, month: 5, day: 3 };
  const dating = { first: date, last: date, approximate: true, calendar: 'julian' as const };
  await database
    .insertInto('change_dated_event')
    .values({
      ...{
        change_id: id,
        kind: siege === true ? 'siege' : 'battle',
        name_es: name,
        name_en: null,
        holds,
      },
      ...{ valid: toPostgresDays(dating), dated: toEdtf(dating), calendar: 'julian' },
      ...{
        location: 'SRID=4326;POINT(5 5)',
        place_id: place,
        result: 'Victoria imperial',
        forms: siege === true ? [] : ['land', 'naval'],
        war_id: war,
        siege_id: siege === true ? null : siege,
      },
    })
    .execute();
  await database
    .insertInto('change_dated_event_party')
    .values([
      {
        ...{ change_id: id, position: 0, role: 'attacker', name: 'Imperio', won: true },
        ...{ entity_id: await idOf('empire'), leaders: 'Un cónsul' },
      },
      {
        ...{ change_id: id, position: 1, role: 'defender', name: 'Rebeldes', won: false },
        ...{ entity_id: null, leaders: null },
      },
    ])
    .execute();
  return id;
}

it('adds a battle, changes it, takes it away, and gives back each version', async () => {
  const before = await everything();
  const added = await publishEvent('Batalla del Valle', { place: await idOf('enclave-city') });
  // One that a change that is gone added does not matter.
  const second = await publishEvent('Batalla del Alto', {
    ...{ year: 90, place: '00000000-0000-4000-8000-0000000000e1' },
  });
  const late = await publishEvent('Batalla futura', { year: 300 });
  await updateMap(database, storage);
  const date = { year: 100, month: 5, day: 3 };
  const first = {
    ...{
      slug: 'batalla-del-valle',
      name: 'Batalla del Valle',
      kind: 'battle',
      forms: ['land', 'naval'],
      point: [5, 5],
    },
    ...{ first: date, last: date, approximate: true, calendar: 'julian', from: 100, to: 100 },
    ...{ place: { slug: 'enclave-city', name: 'Enclave' }, result: 'Victoria imperial' },
    ...{ war: null, siege: null },
    parties: [
      {
        ...{ role: 'attacker', name: 'Imperio', state: 'empire' },
        ...{ leaders: 'Un cónsul', won: true },
      },
      { role: 'defender', name: 'Rebeldes', state: null, leaders: null, won: false },
    ],
    ...{ source: 'Annals', reference: null },
  };
  // In order, and without the one after the end of the map.
  const all = await buildEvents(database);
  expect(all).toMatchObject([{ slug: 'batalla-del-alto', from: 90, place: null }, first]);
  expect(all[1]).toEqual(first);
  expect(await problemOf(late)).toBe('no_years');
  await undo(late);
  await undo(second);

  const changed = await publishEvent('Batalla del Río', { event: added });
  await updateMap(database, storage);
  expect(await buildEvents(database)).toMatchObject([
    { slug: 'batalla-del-valle', name: 'Batalla del Río' },
  ]);
  const removed = await publishEvent('Batalla del Río', { event: added, holds: false });
  await updateMap(database, storage);
  expect(await buildEvents(database)).toEqual([]);

  await undo(changed);
  expect(await buildEvents(database)).toEqual([]);
  await undo(removed);
  expect(await buildEvents(database)).toEqual([first]);
  await undo(added);
  expect(await everything()).toEqual(before);
});

const IMPERIAL = '00000000-0000-4000-8000-0000000000a1';
const REBEL = '00000000-0000-4000-8000-0000000000a2';

/** A change of a war from 100 to 110, where one changes sides. Without `war`, a new one. */
async function publishWar(
  name: string,
  {
    war,
    parent = null,
    holds = true,
    first = 0,
    rebels = 'Rebeldes',
  }: {
    war?: string;
    parent?: string | null;
    holds?: boolean;
    /** The place of the first side, which someone can change. */
    first?: 0 | 1;
    rebels?: string;
  } = {},
): Promise<string> {
  const { id } = await database
    .insertInto('change')
    .values({
      ...{ author_id: author, entity_id: war ?? null, new_wikidata_id: null },
      ...{ new_name_es: war ? null : name, new_name_en: null },
      ...{ source_title: 'Annals', source_url: null, locator: '' },
      ...{ status: 'published', published_at: new Date(Date.UTC(2026, 0, 1, 0, minute++)) },
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  await database
    .insertInto('change_war')
    .values({
      ...{ change_id: id, kind: 'war', name_es: name, name_en: null, holds, parent_id: parent },
      ...{ valid: toPostgresRange(100, 110), dated: '0100/0110', calendar: 'julian', result: null },
    })
    .execute();
  await database
    .insertInto('change_war_side')
    .values([
      { change_id: id, position: first, side_id: IMPERIAL, name: 'Imperiales', won: true },
      { change_id: id, position: 1 - first, side_id: REBEL, name: rebels, won: false },
    ])
    .execute();
  const turncoat = { change_id: id, name: 'Los de la isla', entity_id: null };
  await database
    .insertInto('change_war_member')
    .values([
      {
        ...{ change_id: id, side: first, position: 0, name: 'Imperio' },
        ...{ entity_id: await idOf('empire'), joined: null, withdrew: null },
      },
      { ...turncoat, side: first, position: 1, joined: '0105-09-08', withdrew: null },
      { ...turncoat, side: 1 - first, position: 0, joined: null, withdrew: '0105-09' },
    ])
    .execute();
  return id;
}

it('adds wars inside others, with their battles, which stay without them', async () => {
  const before = await everything();
  const larger = await publishWar('Guerras imperiales');
  const war = await publishWar('Segunda guerra imperial', { parent: larger });
  const battle = await publishEvent('Batalla del Valle', { war });
  await updateMap(database, storage);
  const wars = await buildWars(database);
  expect(wars).toMatchObject([
    { slug: 'guerras-imperiales', parent: null },
    { slug: 'segunda-guerra-imperial', parent: 'guerras-imperiales' },
  ]);
  const all = { joined: null, withdrew: null, from: 100, to: 110 };
  const isle = { name: 'Los de la isla', state: null };
  expect(wars[1]).toMatchObject({
    ...{ from: 100, to: 110, source: 'Annals', reference: null },
    sides: [
      {
        ...{ name: 'Imperiales', won: true },
        members: [
          { name: 'Imperio', state: 'empire', ...all },
          { ...isle, joined: { year: 105, month: 9, day: 8 }, withdrew: null, from: 105, to: 110 },
        ],
      },
      {
        ...{ name: 'Rebeldes', won: false },
        members: [
          {
            ...isle,
            joined: null,
            withdrew: { year: 105, month: 9, day: null },
            from: 100,
            to: 105,
          },
        ],
      },
    ],
  });
  expect(await buildEvents(database)).toMatchObject([{ war: 'segunda-guerra-imperial' }]);

  // What was in it stays, and comes back to it if it does.
  const goes = await publishWar('Guerras imperiales', { war: larger, holds: false });
  const alsoGoes = await publishWar('Segunda guerra imperial', { war, holds: false });
  await updateMap(database, storage);
  expect(await buildWars(database)).toEqual([]);
  expect(await buildEvents(database)).toMatchObject([{ slug: 'batalla-del-valle', war: null }]);
  await undo(alsoGoes);
  expect(await buildWars(database)).toMatchObject([
    { slug: 'segunda-guerra-imperial', parent: null },
  ]);
  await undo(goes);
  expect(await buildWars(database)).toEqual(wars);
  expect(await buildEvents(database)).toMatchObject([{ war: 'segunda-guerra-imperial' }]);
  for (const id of [battle, war, larger]) await undo(id);
  expect(await everything()).toEqual(before);
});

it('puts battles in a siege, with its war, and they stay without it', async () => {
  const before = await everything();
  const war = await publishWar('Guerra del Valle');
  const siege = await publishEvent('Asedio del Valle', { siege: true, war });
  const battle = await publishEvent('Bombardeo del Valle', { siege });
  await updateMap(database, storage);
  const seen = async () =>
    (await buildEvents(database)).map((one) => [one.slug, one.siege, one.war]);
  const all = [
    ['asedio-del-valle', null, 'guerra-del-valle'],
    ['bombardeo-del-valle', 'asedio-del-valle', 'guerra-del-valle'],
  ];
  expect(await seen()).toEqual(all);
  const goes = await publishEvent('Asedio del Valle', { event: siege, siege: true, holds: false });
  await updateMap(database, storage);
  expect(await seen()).toEqual([['bombardeo-del-valle', null, null]]);
  await undo(goes);
  expect(await seen()).toEqual(all);
  for (const id of [battle, siege, war]) await undo(id);
  expect(await everything()).toEqual(before);
});

/** A change of a campaign of the rebels in 105, with two movements. Without `campaign`, a new one. */
async function publishCampaign(
  name: string,
  {
    campaign,
    war,
    events = [],
    holds = true,
  }: { campaign?: string; war?: string; events?: string[]; holds?: boolean } = {},
): Promise<string> {
  const { id } = await database
    .insertInto('change')
    .values({
      ...{ author_id: author, entity_id: campaign ?? null, new_wikidata_id: null },
      ...{ new_name_es: campaign ? null : name, new_name_en: null },
      ...{ source_title: 'Annals', source_url: 'https://example.com/annals', locator: 'II' },
      ...{ status: 'published', published_at: new Date(Date.UTC(2026, 0, 1, 0, minute++)) },
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  await database
    .insertInto('change_campaign')
    .values({
      ...{ change_id: id, name_es: name, name_en: null, holds, leaders: 'Espartaco' },
      ...{ valid: toPostgresRange(105, 105), dated: '0105', calendar: 'julian', result: null },
      ...{ war_id: war ?? null, side_id: war ? REBEL : null, side_name: 'Los rebeldes' },
    })
    .execute();
  const line = (from: number, to: number) =>
    sql<string>`ST_SetSRID(ST_MakeLine(ST_Point(${from}, 5), ST_Point(${to}, 5)), 4326)`;
  await database
    .insertInto('change_campaign_movement')
    .values([
      {
        ...{ change_id: id, position: 0, name: 'Salida', geom: line(1, 5) },
        ...{ departed: '0105-03-01', arrived: '0105-04' },
        ...{ source_title: null, source_url: null, locator: null },
      },
      {
        ...{ change_id: id, position: 1, name: null, geom: line(5, 9) },
        ...{ departed: '0105', arrived: '0105' },
        ...{ source_title: 'Letters', source_url: null, locator: '7' },
      },
    ])
    .execute();
  if (events.length) {
    await database
      .insertInto('change_campaign_event')
      .values(events.map((event_id) => ({ change_id: id, event_id })))
      .execute();
  }
  return id;
}

it('adds campaigns with their movements, which keep their side when the war changes', async () => {
  const before = await everything();
  const war = await publishWar('Guerra de los rebeldes');
  const battle = await publishEvent('Batalla del Valle', { war });
  const campaign = await publishCampaign('Marcha al este', { war, events: [battle] });
  await updateMap(database, storage);
  const [found] = await buildCampaigns(database);
  expect(found).toMatchObject({
    ...{ slug: 'marcha-al-este', from: 105, to: 105, war: 'guerra-de-los-rebeldes', side: 2 },
    ...{ sideName: 'Rebeldes', leaders: 'Espartaco', events: ['batalla-del-valle'] },
    ...{ source: 'Annals', reference: 'https://example.com/annals' },
    movements: [
      {
        ...{ name: 'Salida', source: 'Annals', reference: 'https://example.com/annals' },
        ...{ locator: 'II', departed: { year: 105, month: 3, day: 1 } },
        line: [
          [1, 5],
          [5, 5],
        ],
      },
      { name: null, source: 'Letters', reference: null, locator: '7' },
    ],
  });
  // The second one only has the year, and starts when the first one ends.
  const [one, two] = found?.movements ?? [];
  expect(two?.start).toBeGreaterThanOrEqual(one?.end ?? Number.POSITIVE_INFINITY);

  const edited = await publishWar('Guerra de los rebeldes', { war, first: 1, rebels: 'Esclavos' });
  await updateMap(database, storage);
  expect(await buildCampaigns(database)).toMatchObject([{ side: 1, sideName: 'Esclavos' }]);
  await undo(edited);

  // Without the war or the battle, the campaign stays.
  const goes = await publishWar('Guerra de los rebeldes', { war, holds: false });
  await updateMap(database, storage);
  expect(await buildCampaigns(database)).toMatchObject([
    { war: null, side: null, sideName: 'Los rebeldes', events: ['batalla-del-valle'] },
  ]);
  await undo(goes);
  expect(await buildCampaigns(database)).toEqual([found]);

  const removed = await publishCampaign('Marcha al este', { campaign, holds: false });
  await updateMap(database, storage);
  expect(await buildCampaigns(database)).toEqual([]);
  await undo(removed);
  expect(await buildCampaigns(database)).toEqual([found]);
  for (const id of [campaign, battle, war]) await undo(id);
  expect(await buildCampaigns(database)).toEqual([]);
  expect(await everything()).toEqual(before);
});

it('keeps an island in dispute that is too small for the sea of the map', async () => {
  const id = '00000000-0000-8000-8000-0000000000d1';
  const { source_id } = await database
    .selectFrom('citation')
    .select('source_id')
    .limit(1)
    .executeTakeFirstOrThrow();
  await sql`
    INSERT INTO dispute_version (id, dispute_id, slug, name_es, name_en, valid, geom, reference_url)
    VALUES (${id}, ${id}, 'islet', 'Islote', 'Islet', '[0150-01-01,0201-01-01)',
      ST_Multi(ST_MakeEnvelope(1, -3, 2, -2, 4326)), 'https://example.com')
  `.execute(database);
  await database
    .insertInto('citation')
    .values({ source_id, dispute_version_id: id, locator: 'A1' })
    .execute();
  const change = await publishDispute('Islote', [1, -4, 2, -2], { dispute: id });
  await updateMap(database, storage);
  expect(await disputes()).toMatchObject([{ slug: 'islet', box: [1, -3, 2, -2] }]);
  await undo(change);
  expect(await disputes()).toMatchObject([{ reference: 'https://example.com', source: null }]);
  await database.deleteFrom('dispute_version').execute();
});

it('replaces all the stages of a state, and each one keeps its source', async () => {
  type Stage = [name: string, from: number, to: number, parent?: number];
  const publishStages = async (title: string, ...stages: Stage[]) => {
    const { id } = await database
      .insertInto('change')
      .values({
        ...{ author_id: author, entity_id: await idOf('empire'), new_wikidata_id: null },
        ...{ new_name_es: null, new_name_en: null },
        ...{ source_title: title, source_url: null, locator: 'p. 1' },
        ...{ status: 'published', published_at: new Date(Date.UTC(2026, 0, 1, 0, minute++)) },
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    await database
      .insertInto('change_stages')
      .values({ change_id: id, valid: toPostgresRange(1, 200) })
      .execute();
    await database
      .insertInto('change_stage')
      .values(
        stages.map(([name, from, to, parent = null], position) => ({
          ...{ change_id: id, position, parent, name_es: name, name_en: name },
          valid: toPostgresRange(from, to),
        })),
      )
      .execute();
    await updateMap(database, storage);
    return id;
  };
  const stages = () =>
    list(sql`
      SELECT concat_ws(' ', name_es, ${years}, parent, s.title) AS row
      FROM stage JOIN stage_version v ON v.id = version_id JOIN source s ON s.id = source_id
      WHERE current ORDER BY position
    `);
  const before = await everything();
  const first = await publishStages('Atlas', ['Early', 1, 100], ['Late', 101, 200]);
  const second = await publishStages('Book', ['Late', 101, 200], ['End', 150, 200, 0]);
  expect(await stages()).toEqual(['Late 101-200 Atlas', 'End 150-200 0 Book']);

  // The later one stays as it is, with the source of what it kept.
  await undo(first);
  expect(await stages()).toEqual(['Late 101-200 Atlas', 'End 150-200 0 Book']);
  await sql`
    UPDATE change SET status = 'published', source_title = 'New atlas' WHERE id = ${first}
  `.execute(database);
  await updateMap(database, storage);
  expect(await problemOf(first)).toBeNull();
  await undo(first);
  await undo(second);
  expect(await stages()).toEqual([]);
  expect(await everything()).toEqual(before);
});

/** The state whose colour a territory takes in each period, and the empire of that state. */
const painted = (slug: string) =>
  list(sql`
    SELECT concat_ws(' ', p.slug, realm.slug, ${years}) AS row
    FROM map_territory t JOIN entity e ON e.id = t.entity_id JOIN entity p ON p.id = t.painted_as
    LEFT JOIN entity realm ON realm.id = t.realm_id
    WHERE e.slug = ${slug} ORDER BY valid
  `);

it('gives a region the colour of the state that has it each year', async () => {
  await publish({ name: 'Anjou', region: true, box: [6, 4, 12, 6] });
  await updateMap(database, storage);
  const anjou = { entity: 'anjou' };
  // It is not a state, so the cities stay in theirs.
  expect(await painted('anjou')).toEqual(['anjou 1-200']);
  expect(await relations('middle-city')).toEqual(['empire 1-200']);

  await publish({ ...anjou, type: 'part_of', object: 'empire', years: [11, 100] });
  await publish({ ...anjou, type: 'vassal_of', object: 'neighbour', years: [90, 150] });
  const held = await publish({
    ...{ ...anjou, type: 'region_held_by', object: 'neighbour', years: [41, 50] },
  });
  await publish({ entity: 'empire', type: 'part_of', object: 'neighbour', years: [61, 70] });
  await updateMap(database, storage);
  expect(await painted('anjou')).toEqual([
    ...['anjou 1-10', 'empire 11-40', 'neighbour 41-50', 'empire 51-60'],
    ...['empire neighbour 61-70', 'empire 71-100', 'neighbour 101-150', 'anjou 151-200'],
  ]);
  // The borders themselves are one version, whoever had them.
  expect(
    await list(sql`
    SELECT count(*)::text AS row FROM territory_version JOIN entity e ON e.id = entity_id
    WHERE slug = 'anjou'
  `),
  ).toEqual(['1']);

  await undo(held);
  expect((await painted('anjou')).slice(1, 3)).toEqual(['empire 11-60', 'empire neighbour 61-70']);
});

it('lets a region follow the one that it is inside of', async () => {
  await publish({ name: 'Touraine', region: true, box: [1, 1, 5, 5] });
  await publish({ name: 'Loches', region: true, box: [2, 2, 3, 3], years: [1, 100] });
  await updateMap(database, storage);
  await publish({ entity: 'loches', type: 'region_inside', object: 'touraine' });
  // Even if someone has said by mistake that they are one inside the other.
  await publish({ entity: 'touraine', type: 'region_inside', object: 'loches' });
  await publish({
    ...{ entity: 'touraine', type: 'part_of', object: 'empire', years: [21, 200] },
  });
  await publish({
    ...{ entity: 'loches', type: 'vassal_of', object: 'neighbour', years: [51, 60] },
  });
  await updateMap(database, storage);
  expect(await painted('loches')).toEqual([
    ...['loches 1-20', 'empire 21-50', 'neighbour 51-60', 'empire 61-100'],
  ]);
});

it('draws a region with the colour of its state, and again when that one changes', async () => {
  await publish({ name: 'Blois', region: true, box: [6, 4, 12, 6] });
  await updateMap(database, storage);
  await publish({ entity: 'blois', type: 'part_of', object: 'empire', years: [11, 100] });
  await updateMap(database, storage);
  await publish({ entity: 'empire', hue: 9, shade: 2 });
  await updateMap(database, storage);
  const rows = await database.connection().execute(async (one) => {
    await prepareTerritories(one, [{ from: 1, to: 200 }]);
    return sql<{ from: number; realm: string | null; hue: number; region: boolean }>`
      SELECT from_year AS "from", realm, hue, region FROM pg_temp.tile_territory
      WHERE slug = 'blois' ORDER BY from_year
    `.execute(one);
  });
  expect(rows.rows).toMatchObject([
    { from: 1, realm: null, region: true },
    { from: 11, realm: 'empire', hue: 9, region: true },
    { from: 101, realm: null, region: true },
  ]);
});

it('turns a state into a region, which keeps its links, and back', async () => {
  const before = await everything();
  await publish({ entity: 'empire', type: 'vassal_of', object: 'neighbour', years: [1, 50] });
  const first = await publish({ entity: 'empire', kind: 'region' });
  await updateMap(database, storage);
  expect(await painted('empire')).toEqual(['neighbour 1-50', 'empire 51-200']);
  // Its cities go with whoever has it.
  expect(await relations('west-city')).toEqual(['neighbour 1-50']);
  const [cited] = await list(sql`
    SELECT locator AS row FROM citation JOIN map_relation r ON r.id = entity_relation_id
    WHERE type = 'located_in' AND subject_id = ${await idOf('west-city')}
  `);
  expect(cited).toBe('Borders of empire');
  // A region of a region is of the state that has the second.
  await publish({ name: 'Island', box: [1, 1, 3, 3], region: true });
  await updateMap(database, storage);
  await publish({ entity: 'island', type: 'vassal_of', object: 'empire' });
  await updateMap(database, storage);
  expect(await painted('island')).toEqual(['neighbour 1-50', 'island 51-200']);

  const second = await publish({ entity: 'empire', kind: 'polity' });
  await updateMap(database, storage);
  expect(await relations('west-city')).toEqual(['empire 1-200']);
  await undo(first);
  expect(await painted('empire')).toEqual(['empire 1-200']);
  await undo(second);
  await sql`UPDATE change SET status = 'undone'`.execute(database);
  await updateMap(database, storage);
  expect(await everything()).toEqual(before);
});

it('keeps an empire as an outline when a region leaves it', async () => {
  const outlined = () =>
    list(sql`
      SELECT concat_ws(' ', ${years}, composed) AS row FROM map_territory t
      JOIN entity e ON e.id = t.entity_id WHERE slug = 'empire' ORDER BY valid
    `);
  const outline = async (composed: boolean) =>
    sql`
      UPDATE territory_version SET composed = ${composed}
      WHERE entity_id = ${await idOf('empire')} AND change_id IS NULL
    `.execute(database);
  await outline(true);
  const calculated = await publish({ entity: 'empire', box: [0, 0, 6, 10], years: [51, 100] });
  await sql`
    UPDATE change_territory SET composed = true WHERE change_id = ${calculated}
  `.execute(database);
  await publish({ entity: 'empire', box: [0, 0, 5, 10], years: [101, 150] });
  await updateMap(database, storage);
  // What someone draws is its own land.
  expect(await outlined()).toEqual(['1-50 t', '51-100 t', '101-150 f', '151-200 t']);
  await undo(calculated);
  await outline(false);
});

it('merges a state into another, which takes the years that it did not have, and back', async () => {
  const duchy: [number, number] = [150, 250];
  await publish({ name: 'Duchy', box: [0, 0, 10, 10], years: duchy });
  await publish({ entity: 'empire', type: 'allied_with', object: 'neighbour', years: [20, 30] });
  await publish({ entity: 'neighbour', type: 'vassal_of', object: 'empire', years: [40, 60] });
  await updateMap(database, storage);
  await publish({ name: 'March', region: true, box: [1, 1, 3, 3] });
  await updateMap(database, storage);
  await publish({ entity: 'march', type: 'part_of', object: 'empire', years: [10, 90] });
  await updateMap(database, storage);
  const before = await everything();

  const merge = await publish({ entity: 'empire', into: 'duchy' });
  await updateMap(database, storage);
  expect(await problemOf(merge)).toBeNull();
  expect(await drawn('empire')).toEqual([]);
  // The years that both had are of the one that stays.
  expect(await drawn('duchy')).toEqual(['1-149 0 0 10 10', '150-200 0 0 10 10']);
  expect(await labels('duchy')).toMatchObject([
    expect.stringMatching(/^Empire 1-149/),
    expect.stringMatching(/^Duchy 150-200/),
  ]);
  expect(await relations('duchy', 'allied_with')).toEqual(['neighbour 20-30']);
  expect(await relations('neighbour', 'vassal_of')).toContain('duchy 40-60');
  expect(await painted('march')).toEqual(['march 1-9', 'duchy 10-90', 'march 91-200']);
  expect(await relations('west-city')).toEqual(['duchy 1-200']);
  // The borders still come from where they came.
  expect(
    await list(sql`
      SELECT DISTINCT s.code AS row FROM citation c JOIN source s ON s.id = c.source_id
      JOIN territory_version t ON t.id = territory_version_id
      WHERE t.entity_id = ${await idOf('duchy')} AND t.change_id = ${merge}
    `),
  ).toEqual(['borders']);

  // Nothing else can be said of the one that left.
  const late = await publish({ entity: 'empire', es: 'Otro' });
  await updateMap(database, storage);
  expect(await problemOf(late)).toBe('no_entity');

  await undo(merge);
  expect(await everything()).toEqual(before);
});
