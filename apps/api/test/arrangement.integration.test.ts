import { randomUUID } from 'node:crypto';
import { toPostgresRange } from '@histograph/domain';
import { sql } from 'kysely';
import { afterAll, beforeAll, expect, it } from 'vitest';
import decided from '../../../data/arrangement.json' with { type: 'json' };
import { type Arrangement, arrange } from '../src/arrangement.ts';
import type { Viewer } from '../src/auth.ts';
import { type Panel, startPanel } from './panel.ts';

let panel: Panel;
let admin: Viewer;

beforeAll(async () => {
  panel = await startPanel();
  const { id } = await panel.enter('grace', 'admin');
  admin = await panel.database
    .selectFrom('member')
    .selectAll()
    .where('id', '=', id)
    .executeTakeFirstOrThrow();
  let from = 1;
  for (const slug of ['kingdom', 'republic', 'heart', 'old-heart', 'county']) {
    const entity = randomUUID();
    await panel.database
      .insertInto('entity')
      .values({ id: entity, kind: 'polity', slug, status: 'published' })
      .execute();
    await panel.database
      .insertInto('name_version')
      .values({ entity_id: entity, lang: 'es', name: slug })
      .execute();
    await sql`
      INSERT INTO territory_version (entity_id, valid, geom, border_precision, status)
      SELECT ${entity}, ${toPostgresRange(from, from + 99)}::daterange,
        ST_Multi(ST_MakeEnvelope(0, 0, 1, 1, 4326)), 'approximate', 'published'
    `.execute(panel.database);
    from += 100;
  }
});
afterAll(() => panel?.close());

const arrangement: Arrangement = {
  merges: [
    {
      ...{ name: 'Francia', englishName: 'France', article: 'Historia de Francia' },
      ...{ into: 'republic', others: ['kingdom'] },
    },
    { name: 'Otra', article: 'Otra', into: 'not-there', others: ['county'] },
  ],
  regionMerges: [
    {
      ...{ name: 'Corazón', englishName: 'Heart', article: 'Corazón' },
      ...{ into: 'heart', others: ['old-heart'] },
    },
  ],
  regions: ['heart', 'county'],
};

it('publishes what was decided, and only once', async () => {
  expect(await arrange(panel.database, admin, arrangement)).toEqual({ merged: 2, turned: 2 });
  const { rows } = await sql<{ row: string }>`
    SELECT concat_ws(' ', e.slug, i.slug, n.name_es, n.name_en, k.kind,
      CASE WHEN g.change_id IS NOT NULL THEN 'stages' END, c.status, c.source_url) AS row
    FROM change c JOIN entity e ON e.id = c.entity_id
    LEFT JOIN change_merge m ON m.change_id = c.id LEFT JOIN entity i ON i.id = m.into_id
    LEFT JOIN change_name n ON n.change_id = c.id
    LEFT JOIN change_kind k ON k.change_id = c.id
    LEFT JOIN change_stages g ON g.change_id = c.id
    ORDER BY row
  `.execute(panel.database);
  const history = 'published https://es.wikipedia.org/wiki/Historia_de_Francia';
  const heart = 'published https://es.wikipedia.org/wiki/Coraz%C3%B3n';
  expect(rows.map(({ row }) => row)).toEqual([
    'county region published',
    `heart Corazón Heart ${heart}`,
    'heart region published',
    `kingdom republic ${history}`,
    `old-heart heart ${heart}`,
    `republic Francia France ${history}`,
    `republic stages ${history}`,
  ]);
  expect(await arrange(panel.database, admin, arrangement)).toEqual({ merged: 0, turned: 0 });
});

it('decides one thing for each state', () => {
  const { merges, regionMerges, regions } = decided;
  const leaving = [...merges, ...regionMerges].flatMap(({ others }) => others);
  expect(new Set(leaving).size).toBe(leaving.length);
  const staying = [...merges, ...regionMerges].map(({ into }) => into);
  expect([...staying, ...regions].filter((slug) => leaving.includes(slug))).toEqual([]);
  expect(new Set(staying).size).toBe(staying.length);
  expect(merges.filter(({ into }) => regions.includes(into))).toEqual([]);
});
