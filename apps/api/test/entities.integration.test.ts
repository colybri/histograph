import { queries } from '@histograph/contracts';
import persistedQueries from '@histograph/contracts/persisted-queries.json' with { type: 'json' };
import { createDatabase, type Database, migrate } from '@histograph/db';
import { startPostgis } from '@histograph/db/testing';
import { toPostgresRange } from '@histograph/domain';
import type { FastifyInstance } from 'fastify';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.ts';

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
    await database.insertInto('entity_name').values(names).execute();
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

  app = await buildApp({ database, version: 'test', persistedQueries });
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
    const aragon = { type: 'PART_OF', inverse: true, entity: { slug: 'aragon' } };
    expect(data.entity.relations).toHaveLength(3);
    expect(data.entity.relations).toMatchObject([
      { from: -26, to: 200, entity: { slug: 'roman-empire-proper' } },
      { ...aragon, from: 1, to: 80 },
      { ...aragon, from: 90, to: 100 },
    ]);
  });

  it.each(['draft', 'nothing'])('does not know "%s"', async (slug) => {
    expect(await ask(queries.StateCard, { slug })).toEqual({ data: { entity: null } });
  });
});

describe('search', () => {
  const search = async (text: string) => {
    const { data } = await ask(queries.StateSearch, { text });
    return data.search.map(({ slug }: { slug: string }) => slug);
  };

  it.each([
    ['imperio', ['roman-empire']],
    ['ROMANO', ['roman-empire']],
    ['roman empire', ['roman-empire']],
    ['aragon', ['aragon']],
    ['  reino   de aragón ', ['aragon']],
    ['aragno', ['aragon']],
    ['dai viet', ['dai-viet']],
    ['100%', []],
    [' ', []],
  ])('finds "%s"', async (text, slugs) => {
    expect(await search(text)).toEqual(slugs);
  });

  it('does not accept endless texts nor pages', async () => {
    const response = await app.inject({
      url: `/graphql/queries/${queries.StateSearch}`,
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
