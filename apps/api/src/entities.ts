import type { Database } from '@histograph/db';
import { fromPostgresYear, toPostgresDate } from '@histograph/domain';
import DataLoader from 'dataloader';
import { type RawBuilder, sql } from 'kysely';
import { type Stage, stagesOf } from './stages.ts';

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
  kind: 'polity' | 'group' | 'city';
  hue: number;
  shade: number;
}

export interface City extends Period {
  longitude: number;
  latitude: number;
  since: 'founded' | 'recorded' | 'occupied' | 'person' | 'capital';
}

export interface Territory extends Period {
  id: string;
  areaKm2: number;
  borderPrecision: 'approximate' | 'moderate' | 'legal';
}

export interface Relation extends Period {
  type: string;
  /** In Spanish, as the entity of the card says it: "Sus vasallos". */
  label: string;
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
export const years = (range: RawBuilder<unknown>) => sql`
  extract(year FROM lower(${range}))::int AS "from",
  extract(year FROM upper(${range}) - 1)::int AS "to"
`;
export const toPeriod = <T extends Period>(row: T): T => ({
  ...row,
  from: fromPostgresYear(row.from),
  to: fromPostgresYear(row.to),
});

const entityColumns = sql`
  e.id, e.slug, e.kind, e.wikidata_id AS "wikidataId", e.hue, e.shade,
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
 * States and cities by name in any language, without accents. The best match goes first. Among
 * equals, states go before cities, the largest ones first, and then the best known cities. Names that look alike only count when none has the text.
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
      SELECT entity_id, rank, max(area_km2) AS area, NULL::int AS prominence
      FROM match JOIN territory_version t USING (entity_id)
      WHERE rank IS NOT NULL AND t.status = 'published' AND t.hypothesis = 'main'
        AND NOT isempty(t.shown)
      GROUP BY entity_id, rank
      UNION ALL
      SELECT entity_id, rank, NULL, prominence FROM match JOIN city USING (entity_id)
      WHERE rank IS NOT NULL
    )
    SELECT ${entityColumns}
    FROM found JOIN entity e ON e.id = found.entity_id
    WHERE e.status = 'published' AND e.kind <> 'group'
      AND (rank < 3 OR NOT EXISTS (SELECT FROM found WHERE rank < 3))
      -- The heart of an empire has the name of the empire, which is already in the list.
      AND NOT EXISTS (
        SELECT FROM map_relation r
        JOIN entity_name own ON own.entity_id = r.subject_id
        JOIN entity_name realm ON realm.entity_id = r.object_id
          AND realm.lang = own.lang AND realm.name = own.name
        WHERE r.subject_id = e.id AND r.type = 'part_of'
      )
    ORDER BY rank, area DESC NULLS LAST, prominence DESC, e.slug
    LIMIT ${first}
  `.execute(database);
  return rows;
}

/**
 * The cities of a state in a year, also the ones of the states that it is made of. Its capitals go
 * first, and then the best known ones.
 */
export async function citiesOf(
  database: Database,
  state: string,
  year: number,
  first: number,
): Promise<{ total: number; cities: (Entity & { capital: boolean })[] }> {
  const day = sql`${toPostgresDate(year)}::date`;
  const { rows } = await sql<Entity & { capital: boolean; total: number }>`
    WITH member AS (
      SELECT ${state}::uuid AS id
      UNION
      SELECT subject_id FROM map_relation
      WHERE object_id = ${state} AND type = 'part_of' AND valid @> ${day}
    ), inside AS (
      SELECT DISTINCT subject_id AS id FROM map_relation
      WHERE object_id IN (SELECT id FROM member) AND type = 'located_in' AND valid @> ${day}
    )
    SELECT ${entityColumns}, count(*) OVER ()::int AS total, EXISTS (
      SELECT FROM map_relation
      WHERE subject_id = e.id AND object_id = ${state} AND type = 'capital_of' AND valid @> ${day}
    ) AS capital
    FROM inside JOIN entity e USING (id) JOIN city ON city.entity_id = e.id
    WHERE e.status = 'published'
    ORDER BY capital DESC, prominence DESC, e.slug
    LIMIT ${first}
  `.execute(database);
  return { total: rows[0]?.total ?? 0, cities: rows };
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
          ${years(sql`period`)}
        FROM territory_version, LATERAL unnest(shown) AS period
        WHERE entity_id = ANY(${ids}::uuid[]) AND status = 'published' AND hypothesis = 'main'
        ORDER BY period
      `.execute(database);
      return rows.map(toPeriod);
    }),

    stages: many<Stage>((ids) => stagesOf(database, ids)),

    city: new DataLoader<string, City | null>(async (ids) => {
      const { rows } = await sql<City & { key: string }>`
        SELECT entity_id AS key, ST_X(location) AS longitude, ST_Y(location) AS latitude, since,
          ${years(sql`valid`)}
        FROM city WHERE entity_id = ANY(${ids}::uuid[])
      `.execute(database);
      const byId = new Map(rows.map((row) => [row.key, toPeriod(row)]));
      return ids.map((id) => byId.get(id) ?? null);
    }),

    /**
     * Seen from either end, and without cutting a period in two when it goes on. A state can have
     * thousands of cities over time, so they are apart: `citiesOf`.
     */
    relations: many<Relation>(async (ids) => {
      const { rows } = await sql<Relation & { key: string }>`
        SELECT key, type, CASE WHEN merged.inverse THEN rt.inverse ELSE rt.name END AS label,
          merged.inverse, other, ${years(sql`period`)}
        FROM (
          SELECT key, type, inverse, other, unnest(range_agg(valid)) AS period
          FROM (
            SELECT subject_id AS key, type, false AS inverse, object_id AS other, valid
            FROM map_relation WHERE subject_id = ANY(${ids}::uuid[])
            UNION ALL
            SELECT object_id, type, true, subject_id, valid
            FROM map_relation WHERE object_id = ANY(${ids}::uuid[])
              AND type NOT IN ('located_in', 'capital_of')
          ) AS seen
          JOIN entity e ON e.id = other AND e.status = 'published'
          GROUP BY key, type, inverse, other
        ) AS merged JOIN relation_type rt ON rt.code = type
        ORDER BY period, type, other
      `.execute(database);
      return rows.map(toPeriod);
    }),

    citations: many<Citation>(async (ids) => {
      const { rows } = await sql<Citation & { key: string }>`
        SELECT coalesce(territory_version_id, city.entity_id) AS key,
          locator, title, url, license, attribution
        FROM citation JOIN source ON source.id = source_id
        LEFT JOIN city ON city.version_id = city_version_id
        WHERE territory_version_id = ANY(${ids}::uuid[]) OR city.entity_id = ANY(${ids}::uuid[])
        ORDER BY source.code, locator
      `.execute(database);
      return rows;
    }),
  };
}

export type Loaders = ReturnType<typeof createLoaders>;
