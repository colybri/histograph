import type { Database } from '@histograph/db';
import { fromPostgresYear } from '@histograph/domain';
import DataLoader from 'dataloader';
import { type RawBuilder, sql } from 'kysely';

/** Years are astronomical and both ends are included. */
export interface Period {
  from: number;
  to: number;
}

export interface Entity {
  id: string;
  slug: string;
  name: string;
  englishName: string | null;
  wikidataId: string | null;
}

export interface Territory extends Period {
  id: string;
  areaKm2: number;
  borderPrecision: 'approximate' | 'moderate' | 'legal';
}

export interface Relation extends Period {
  type: string;
  inverse: boolean;
  other: string;
}

export interface Citation {
  locator: string;
  title: string;
  url: string;
  license: string;
  attribution: string;
}

/** The first and the last year of a `daterange`, as PostgreSQL counts them. */
const years = (range: RawBuilder<unknown>) => sql`
  extract(year FROM lower(${range}))::int AS "from",
  extract(year FROM upper(${range}) - 1)::int AS "to"
`;
const toPeriod = <T extends Period>(row: T): T => ({
  ...row,
  from: fromPostgresYear(row.from),
  to: fromPostgresYear(row.to),
});

const entityColumns = sql`
  e.id, e.slug, e.wikidata_id AS "wikidataId",
  coalesce(
    (SELECT name FROM entity_name n WHERE n.entity_id = e.id AND lang = 'es' ORDER BY valid DESC LIMIT 1),
    (SELECT name FROM entity_name n WHERE n.entity_id = e.id AND lang = 'en' ORDER BY valid DESC LIMIT 1),
    e.slug
  ) AS name,
  (SELECT name FROM entity_name n WHERE n.entity_id = e.id AND lang = 'en' ORDER BY valid DESC LIMIT 1)
    AS "englishName"
`;

export async function findEntity(database: Database, slug: string): Promise<Entity | undefined> {
  const { rows } = await sql<Entity>`
    SELECT ${entityColumns} FROM entity e WHERE e.slug = ${slug} AND e.status = 'published'
  `.execute(database);
  return rows[0];
}

/**
 * States by name in any language, without accents. The best match goes first and,
 * among equals, the one that grew the largest. Names that look alike only count when none has the text.
 */
export async function searchEntities(
  database: Database,
  text: string,
  first: number,
): Promise<Entity[]> {
  const words = text.trim().replace(/\s+/g, ' ');
  if (!words) return [];
  const { rows } = await sql<Entity>`
    WITH query AS (SELECT lower(unaccent(${words})) AS q),
    match AS (
      SELECT n.entity_id, min(CASE
        WHEN plain = q THEN 0
        WHEN strpos(' ' || plain, ' ' || q) > 0 THEN 1
        WHEN strpos(plain, q) > 0 THEN 2
        WHEN word_similarity(q, plain) >= 0.5 THEN 3
      END) AS rank
      FROM query, entity_name n, LATERAL (SELECT lower(unaccent(n.name)) AS plain) p
      GROUP BY n.entity_id
    ),
    found AS (
      SELECT entity_id, rank, max(area_km2) AS area
      FROM match JOIN territory_version t USING (entity_id)
      WHERE rank IS NOT NULL AND t.status = 'published' AND t.hypothesis = 'main'
      GROUP BY entity_id, rank
    )
    SELECT ${entityColumns}
    FROM found JOIN entity e ON e.id = found.entity_id
    WHERE e.status = 'published' AND e.kind <> 'group'
      AND (rank < 3 OR NOT EXISTS (SELECT FROM found WHERE rank < 3))
      -- The heart of an empire has the name of the empire, which is already in the list.
      AND NOT EXISTS (
        SELECT FROM entity_relation r
        JOIN entity_name own ON own.entity_id = r.subject_id
        JOIN entity_name realm ON realm.entity_id = r.object_id
          AND realm.lang = own.lang AND realm.name = own.name
        WHERE r.subject_id = e.id AND r.type = 'part_of'
      )
    ORDER BY rank, area DESC, e.slug
    LIMIT ${first}
  `.execute(database);
  return rows;
}

/** Each one asks the database once for everything that a query needs. */
export function createLoaders(database: Database) {
  const many = <T>(load: (ids: readonly string[]) => Promise<(T & { key: string })[]>) =>
    new DataLoader<string, T[]>(async (ids) => {
      const groups = Map.groupBy(await load(ids), ({ key }) => key);
      return ids.map((id) => groups.get(id) ?? []);
    });

  return {
    entity: new DataLoader<string, Entity>(async (ids) => {
      const { rows } = await sql<Entity>`
        SELECT ${entityColumns} FROM entity e WHERE e.id = ANY(${ids}::uuid[])
      `.execute(database);
      const byId = new Map(rows.map((row) => [row.id, row]));
      return ids.map((id) => byId.get(id) ?? new Error(`There is no entity ${id}`));
    }),

    /** In order of time. */
    territories: many<Territory>(async (ids) => {
      const { rows } = await sql<Territory & { key: string }>`
        SELECT entity_id AS key, id, area_km2 AS "areaKm2", border_precision AS "borderPrecision",
          ${years(sql`valid`)}
        FROM territory_version
        WHERE entity_id = ANY(${ids}::uuid[]) AND status = 'published' AND hypothesis = 'main'
        ORDER BY valid
      `.execute(database);
      return rows.map(toPeriod);
    }),

    /** Seen from either end, and without cutting a period in two when it goes on. */
    relations: many<Relation>(async (ids) => {
      const { rows } = await sql<Relation & { key: string }>`
        SELECT key, type, inverse, other, ${years(sql`period`)}
        FROM (
          SELECT key, type, inverse, other, unnest(range_agg(valid)) AS period
          FROM (
            SELECT subject_id AS key, type, false AS inverse, object_id AS other, valid
            FROM entity_relation WHERE subject_id = ANY(${ids}::uuid[])
            UNION ALL
            SELECT object_id, type, true, subject_id, valid
            FROM entity_relation WHERE object_id = ANY(${ids}::uuid[])
          ) AS seen
          JOIN entity e ON e.id = other AND e.status = 'published'
          GROUP BY key, type, inverse, other
        ) AS merged
        ORDER BY period, type, other
      `.execute(database);
      return rows.map(toPeriod);
    }),

    citations: many<Citation>(async (ids) => {
      const { rows } = await sql<Citation & { key: string }>`
        SELECT territory_version_id AS key, locator, title, url, license, attribution
        FROM citation JOIN source ON source.id = source_id
        WHERE territory_version_id = ANY(${ids}::uuid[])
        ORDER BY source.code, locator
      `.execute(database);
      return rows;
    }),
  };
}

export type Loaders = ReturnType<typeof createLoaders>;
