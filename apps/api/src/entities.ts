import type { Database } from '@histograph/db';
import { fromPostgresYear, toPostgresDate } from '@histograph/domain';
import DataLoader from 'dataloader';
import { sql } from 'kysely';
import type { Citation } from './citation.ts';
import { type Period, toPeriod, years } from './period.ts';
import { type Resource, resourcesOf } from './resources.ts';
import { type Stage, stagesOf } from './stages.ts';

export interface Entity {
  id: string;
  slug: string;
  name: string;
  englishName: string | null;
  wikidataId: string | null;
  kind: 'polity' | 'group' | 'region' | 'city' | 'site';
  hue: number;
  shade: number;
  isCulture: boolean;
  /** In Spanish. */
  description: string | null;
}

/** The ones that are in a point, and not in some borders. */
export const isPlace = ({ kind }: Pick<Entity, 'kind'>): boolean =>
  kind === 'city' || kind === 'site';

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

/** What it is called in some years. */
export interface DatedName {
  lang: 'es' | 'en';
  name: string;
  /** Nothing if it is from the beginning, or until the end. */
  from: number | null;
  to: number | null;
}

export interface Relation extends Period {
  type: string;
  /** In Spanish, as the entity of the card says it: "Sus vasallos". */
  label: string;
  inverse: boolean;
  other: string;
}

const entityColumns = sql`
  e.id, e.slug, e.kind, e.wikidata_id AS "wikidataId", e.hue, e.shade,
  e.is_culture AS "isCulture", e.description,
  coalesce(name_of(e.id, 'es'), name_of(e.id, 'en'), e.slug) AS name,
  name_of(e.id, 'en') AS "englishName"
`;

export async function findEntity(database: Database, slug: string): Promise<Entity | undefined> {
  const { rows } = await sql<Entity>`
    SELECT ${entityColumns} FROM entity e
    -- The address of one that was merged leads to the one that took it.
    WHERE e.id = (SELECT current_entity(id) FROM entity WHERE slug = ${slug})
      AND e.status = 'published'
  `.execute(database);
  return rows[0];
}

/**
 * States, regions, cities and sites by name in any language, without accents. The best match goes first. Among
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
    called AS (
      SELECT entity_id, name FROM entity_name
      UNION ALL
      SELECT id, name FROM entity, unnest(ARRAY[general_name_es, general_name_en]) AS name
      WHERE name IS NOT NULL
    ),
    match AS (
      SELECT n.entity_id, min(CASE
        WHEN plain = q THEN 0
        WHEN strpos(' ' || plain, ' ' || q) > 0 THEN 1
        WHEN strpos(plain, q) > 0 THEN 2
        WHEN word_similarity(q, plain) >= 0.5 THEN 3
      END) AS rank
      FROM query, called n, LATERAL (SELECT lower(unaccent(n.name)) AS plain) p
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
        WHERE r.subject_id = e.id AND r.type = 'part_of' AND e.kind = 'polity'
      )
    ORDER BY rank, area DESC NULLS LAST, prominence DESC, e.slug
    LIMIT ${first}
  `.execute(database);
  return rows;
}

/**
 * The cities or the sites of a state in a year, also the ones of the states that it is made of. Its capitals go
 * first, and then the best known ones.
 */
export async function citiesOf(
  database: Database,
  state: string,
  year: number,
  first: number,
  kind: 'city' | 'site' = 'city',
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
    WHERE e.status = 'published' AND e.kind = ${kind}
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

    names: many<DatedName>(async (ids) => {
      const { rows } = await sql<DatedName & { key: string }>`
        SELECT entity_id AS key, lang, name, ${years(sql`valid`)}
        FROM entity_name WHERE entity_id = ANY(${ids}::uuid[]) AND lang IN ('es', 'en')
        ORDER BY lang DESC, valid
      `.execute(database);
      return rows.map(({ from, to, ...name }) => ({
        ...name,
        from: from === null ? null : fromPostgresYear(from),
        to: to === null ? null : fromPostgresYear(to),
      }));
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

    /** Where the description comes from. */
    descriptionCitation: new DataLoader<string, Citation | null>(async (ids) => {
      const { rows } = await sql<Citation & { key: string }>`
        SELECT DISTINCT ON (d.entity_id) d.entity_id AS key, c.locator, s.title, s.url, s.license,
          s.attribution
        FROM description_version d JOIN change c ON c.id = d.change_id
        JOIN source s ON s.change_id = c.id
        WHERE d.entity_id = ANY(${ids}::uuid[])
        ORDER BY d.entity_id, d.layer DESC
      `.execute(database);
      const byId = new Map(rows.map((row) => [row.key, row]));
      return ids.map((id) => byId.get(id) ?? null);
    }),

    resources: many<Resource>((ids) => resourcesOf(database, ids)),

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

/** Around the borders of all its years: west, south, east and north. Nothing without borders. */
export async function extentOf(database: Database, entity: string): Promise<number[] | null> {
  const { rows } = await sql<{ extent: number[] | null }>`
    WITH whole AS (
      SELECT ST_Extent(geom) AS box FROM map_territory WHERE entity_id = ${entity}
    ), chosen AS (
      SELECT CASE
        -- What seems to go around the world may only cross its other side.
        WHEN ST_XMax(box) - ST_XMin(box) > 300 THEN (
          SELECT ST_Extent(ST_ShiftLongitude(geom)) FROM map_territory WHERE entity_id = ${entity}
        )
        ELSE box
      END AS other, box FROM whole
    ), best AS (
      SELECT CASE WHEN ST_XMax(other) - ST_XMin(other) < ST_XMax(box) - ST_XMin(box)
        THEN other ELSE box END AS box
      FROM chosen
    )
    SELECT ARRAY[ST_XMin(box), ST_YMin(box), ST_XMax(box), ST_YMax(box)] AS extent
    FROM best WHERE box IS NOT NULL
  `.execute(database);
  return rows[0]?.extent ?? null;
}
