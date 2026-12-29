import { queries } from '@histograph/contracts';
import persistedQueries from '@histograph/contracts/persisted-queries.json' with { type: 'json' };
import { createDatabase, type Database, migrate } from '@histograph/db';
import { startPostgis } from '@histograph/db/testing';
import { toPostgresRange } from '@histograph/domain';
import type { FastifyInstance } from 'fastify';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.ts';
import { createLoaders } from '../src/entities.ts';
import { testAuth } from './panel.ts';

let container: Awaited<ReturnType<typeof startPostgis>>;
let database: Database;
let app: FastifyInstance;

const id = (n: number) => `00000000-0000-8000-8000-${String(n).padStart(12, '0')}`;
const square = (side: number) => `MULTIPOLYGON(((0 0,${side} 0,${side} ${side},0 ${side},0 0)))`;

beforeAll(async () => {
  container = await startPostgis();
  database = createDatabase(container.getConnectionUri());
  await migrate(database);
  await database
    .insertInto('source')
    .values({
      ...{ id: id(100), code: 'atlas', title: 'Atlas', version: '1' },
      ...{ url: 'https://example.com', license: 'CC0', attribution: 'Atlas' },
    })
    .execute();

  // An empire whose heart has its name, a province, a draft and a group.
  const states = [
    { n: 1, slug: 'roman-empire', en: 'Roman Empire', es: 'Imperio romano' },
    { n: 2, slug: 'roman-empire-proper', en: 'Roman Empire', es: 'Imperio romano' },
    { n: 3, slug: 'aragon', en: 'Kingdom of Aragon', es: 'Reino de Aragón' },
    { n: 4, slug: 'draft', en: 'Roman Draft', status: 'draft' as const },
    { n: 5, slug: 'romans', en: 'Romans', kind: 'group' },
    { n: 6, slug: 'dai-viet', en: 'Đại Việt' },
  ];
  for (const { n, slug, en, es, kind = 'polity', status = 'published' } of states) {
    await database
      .insertInto('entity')
      .values({ id: id(n), kind, slug, status })
      .execute();
    const names = [{ entity_id: id(n), lang: 'en', name: en }];
    if (es) names.push({ entity_id: id(n), lang: 'es', name: es });
    await database.insertInto('name_version').values(names).execute();
  }
  const territories = [
    { n: 1, from: -26, to: 0, side: 2 },
    { n: 1, from: 1, to: 100, side: 4 },
    { n: 1, from: 101, to: 200, side: 4 },
    { n: 2, from: -26, to: 200, side: 1 },
    { n: 3, from: 1035, to: 1707, side: 1 },
    { n: 4, from: 1, to: 2, side: 9 },
    { n: 5, from: 1, to: 2, side: 9 },
    { n: 6, from: 1054, to: 1400, side: 1 },
  ];
  for (const { n, from, to, side } of territories) {
    const { id: territory } = await database
      .insertInto('territory_version')
      .values({
        ...{ entity_id: id(n), valid: toPostgresRange(from, to), status: 'published' },
        ...{ border_precision: 'approximate', geom: sql`ST_GeomFromText(${square(side)}, 4326)` },
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    await database
      .insertInto('citation')
      .values({ source_id: id(100), territory_version_id: territory, locator: `p. ${from}` })
      .execute();
  }
  const relation = (subject: number, from: number, to: number, type = 'part_of') => ({
    ...{ subject_id: id(subject), object_id: id(1), type, valid: toPostgresRange(from, to) },
  });
  await database
    .insertInto('entity_relation')
    .values([
      relation(2, -26, 200),
      relation(3, 1, 50),
      relation(3, 51, 80),
      relation(3, 90, 100),
      relation(4, 1, 2),
    ])
    .execute();

  // Two cities of the province of the empire. One of them was its capital for a time.
  const cities = [
    { n: 7, slug: 'tarraco-city', en: 'Tarraco', es: 'Tarraco', prominence: 5 },
    { n: 8, slug: 'aragon-city', en: 'Aragon', es: 'Aragón', prominence: 9 },
  ];
  for (const { n, slug, en, es, prominence } of cities) {
    await database
      .insertInto('entity')
      .values({ id: id(n), kind: 'city', slug, status: 'published' })
      .execute();
    await database
      .insertInto('name_version')
      .values([
        { entity_id: id(n), lang: 'en', name: en },
        { entity_id: id(n), lang: 'es', name: es },
      ])
      .execute();
    await database
      .insertInto('city_version')
      .values({
        ...{ id: id(n), entity_id: id(n), location: sql`ST_SetSRID(ST_MakePoint(1, 41), 4326)` },
        ...{ valid: toPostgresRange(-217, 2024), since: 'founded', prominence },
      })
      .execute();
    await database
      .insertInto('citation')
      .values({ source_id: id(100), city_version_id: id(n), locator: `city ${n}` })
      .execute();
  }
  const inside = (city: number, state: number, type: string, from: number, to: number) => ({
    ...{ subject_id: id(city), object_id: id(state), type, valid: toPostgresRange(from, to) },
  });
  await database
    .insertInto('entity_relation')
    .values([
      inside(7, 3, 'located_in', 1, 100),
      inside(8, 3, 'located_in', 1, 60),
      inside(7, 1, 'capital_of', 20, 40),
    ])
    .execute();

  app = await buildApp({ database, auth: testAuth(database), version: 'test', persistedQueries });
});

afterAll(async () => {
  await app?.close();
  await database?.destroy();
  await container?.stop();
});

const ask = async (hash: string, variables: object) => {
  const query = { variables: JSON.stringify(variables) };
  const response = await app.inject({ url: `/graphql/queries/${hash}`, query });
  expect(response.headers['access-control-allow-origin']).toBe('*');
  return response.json();
};

describe('card of a state', () => {
  it('says where to look to see all the borders that it has had', async () => {
    const extent = async (slug: string) =>
      (await ask(queries.StateExtent, { slug })).data.entity.extent;
    expect(await extent('roman-empire')).toEqual([0, 0, 4, 4]);
    expect(await extent('tarraco-city')).toBeNull();

    // On both sides of the antimeridian, like Russia.
    const sides = 'MULTIPOLYGON(((170 0,180 0,180 5,170 5,170 0)),((-180 0,-170 0,-170 5,-180 0)))';
    const both = sql<string>`ST_GeomFromText(${sides}, 4326)`;
    const { id: added } = await database
      .insertInto('territory_version')
      .values({
        ...{ entity_id: id(3), valid: toPostgresRange(1800, 1801), status: 'published' },
        ...{ border_precision: 'approximate', geom: both },
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    expect(await extent('aragon')).toEqual([0, 0, 190, 5]);
    await database.deleteFrom('territory_version').where('id', '=', added).execute();
  });

  it('says when it existed, how large it was, and where each border comes from', async () => {
    const { data } = await ask(queries.StateCard, { slug: 'roman-empire' });
    expect(data.entity).toMatchObject({
      name: 'Imperio romano',
      englishName: 'Roman Empire',
      firstYear: -26,
      lastYear: 200,
      largest: { from: 1 },
    });
    expect(data.entity.territories).toHaveLength(3);
    expect(data.entity.territories[0]).toMatchObject({
      from: -26,
      to: 0,
      borderPrecision: 'APPROXIMATE',
      citations: [{ title: 'Atlas', license: 'CC0', locator: 'p. -26' }],
    });
  });

  it('joins the periods of a relation that follow each other, and hides drafts', async () => {
    const { data } = await ask(queries.StateCard, { slug: 'roman-empire' });
    const aragon = { typeCode: 'part_of', label: 'Formado por', entity: { slug: 'aragon' } };
    expect(data.entity.relations).toHaveLength(3);
    expect(data.entity.relations).toMatchObject([
      { from: -26, to: 200, entity: { slug: 'roman-empire-proper' } },
      { ...aragon, from: 1, to: 80 },
      { ...aragon, from: 90, to: 100 },
    ]);
  });

  it('says every name that it has had, and in which years', async () => {
    await database
      .insertInto('name_version')
      .values({ entity_id: id(6), lang: 'es', name: 'Dai Viet', valid: toPostgresRange(-5, 1400) })
      .execute();
    expect(await createLoaders(database).names.load(id(6))).toMatchObject([
      { lang: 'es', name: 'Dai Viet', from: -5, to: 1400 },
      { lang: 'en', name: 'Đại Việt', from: null, to: null },
    ]);
  });

  it.each(['draft', 'nothing'])('does not know "%s"', async (slug) => {
    expect(await ask(queries.StateCard, { slug })).toEqual({ data: { entity: null } });
  });
});

describe('cities', () => {
  const citiesOf = async (slug: string, year: number) => {
    const { data } = await ask(queries.StateCities, { slug, year });
    const { total, cities } = data.entity.cities;
    return [
      total,
      ...cities.map((c: { capital: boolean; entity: { slug: string } }) => [
        c.entity.slug,
        c.capital,
      ]),
    ];
  };

  it('says where a city was, since when it is known, and from which source', async () => {
    const { data } = await ask(queries.CityCard, { slug: 'tarraco-city' });
    expect(data.entity).toMatchObject({
      name: 'Tarraco',
      firstYear: -217,
      lastYear: 2024,
      city: { since: 'FOUNDED', citations: [{ locator: 'city 7' }] },
      relations: [
        {
          typeCode: 'located_in',
          label: 'Pertenece a',
          from: 1,
          to: 100,
          entity: { slug: 'aragon' },
        },
        {
          typeCode: 'capital_of',
          label: 'Capital de',
          from: 20,
          to: 40,
          entity: { slug: 'roman-empire' },
        },
      ],
    });
  });

  it('lists the ones of a state in a year, with its capital first', async () => {
    expect(await citiesOf('aragon', 30)).toEqual([
      2,
      ['aragon-city', false],
      ['tarraco-city', false],
    ]);
    // The ones of its provinces are also of the empire.
    expect(await citiesOf('roman-empire', 30)).toEqual([
      2,
      ['tarraco-city', true],
      ['aragon-city', false],
    ]);
    expect(await citiesOf('roman-empire', 70)).toEqual([1, ['tarraco-city', false]]);
    // Aragon was not part of the empire then.
    expect(await citiesOf('roman-empire', 85)).toEqual([0]);
  });

  it('are not among the relations of the state', async () => {
    const { data } = await ask(queries.StateCard, { slug: 'aragon' });
    const types = data.entity.relations.map(({ typeCode }: { typeCode: string }) => typeCode);
    expect(new Set(types)).toEqual(new Set(['part_of']));
  });

  it('rejects a year out of range', async () => {
    const response = await app.inject({
      url: `/graphql/queries/${queries.StateCities}`,
      query: { variables: JSON.stringify({ slug: 'aragon', year: -5000 }) },
    });
    expect(response.statusCode).toBe(400);
  });
});

describe('search', () => {
  const search = async (text: string) => {
    const { data } = await ask(queries.Search, { text });
    return data.search.map(({ slug }: { slug: string }) => slug);
  };

  it.each([
    ['imperio', ['roman-empire']],
    ['ROMANO', ['roman-empire']],
    ['roman empire', ['roman-empire']],
    // A name that is exactly the text goes before one that only has it.
    ['aragon', ['aragon-city', 'aragon']],
    ['tarraco', ['tarraco-city']],
    ['  reino   de aragón ', ['aragon']],
    ['aragno', ['aragon', 'aragon-city']],
    ['dai viet', ['dai-viet']],
    ['100%', []],
    [' ', []],
  ])('finds "%s"', async (text, slugs) => {
    expect(await search(text)).toEqual(slugs);
  });

  it('does not accept endless texts nor pages', async () => {
    const response = await app.inject({
      url: `/graphql/queries/${queries.Search}`,
      query: { variables: JSON.stringify({ text: 'a'.repeat(101) }) },
    });
    expect(response.statusCode).toBe(400);
    const { errors } = (
      await app.inject({
        method: 'POST',
        url: '/graphql',
        payload: { query: '{ search(text: "a", first: 51) { slug } }' },
      })
    ).json();
    expect(errors[0].message).toMatch('from 1 to 50');
  });
});

it('gives the resources of a card, by kind and in their order', async () => {
  const { id: author } = await database
    .insertInto('member')
    .values({ name: 'Rita', email: 'rita@example.org', role: 'editor' })
    .returning('id')
    .executeTakeFirstOrThrow();
  const url = 'https://example.org';
  const all = [
    { kind: 'video', title: 'Without place', url, n: 200, cards: [1] },
    { kind: 'video', title: 'Second', url, position: 2, n: 201, cards: [1, 3] },
    { kind: 'video', title: 'Taken away', url, holds: false, n: 202, cards: [1] },
    { kind: 'monograph', title: 'A book', about: toPostgresRange(-5, 10), n: 203, cards: [1] },
  ] as const;
  for (const { n, cards, ...row } of all) {
    await database
      .insertInto('change')
      .values({
        ...{ id: id(n), author_id: author, source_title: 'Histograph', locator: '' },
        ...{ entity_id: null, new_name_es: row.title, new_name_en: null },
        ...{ new_wikidata_id: null, source_url: null },
      })
      .execute();
    await database
      .insertInto('resource_version')
      .values({
        ...{ holds: true, ...row, id: id(n), resource_id: id(n), change_id: id(n) },
        ...{ slug: row.title.toLowerCase().replaceAll(' ', '-'), layer: String(n), current: true },
      })
      .execute();
    await database
      .insertInto('resource_entity')
      .values(cards.map((card, position) => ({ version_id: id(n), position, entity_id: id(card) })))
      .execute();
  }
  const query = `{
    entity(slug: "roman-empire") { resources { slug kind from to entities { name } } }
    other: entity(slug: "dai-viet") { resources { slug } }
    resources { title }
    resource(slug: "a-book") { title }
  }`;
  const response = await app.inject({ method: 'POST', url: '/graphql', payload: { query } });
  const none = { from: null, to: null };
  const rome = { name: 'Imperio romano' };
  expect(response.json().data).toEqual({
    entity: {
      resources: [
        { slug: 'a-book', kind: 'MONOGRAPH', from: -5, to: 10, entities: [rome] },
        {
          ...{ slug: 'second', kind: 'VIDEO', ...none },
          entities: [rome, { name: 'Reino de Aragón' }],
        },
        { slug: 'without-place', kind: 'VIDEO', ...none, entities: [rome] },
      ],
    },
    other: { resources: [] },
    resources: [{ title: 'A book' }, { title: 'Second' }, { title: 'Without place' }],
    resource: { title: 'A book' },
  });
});
