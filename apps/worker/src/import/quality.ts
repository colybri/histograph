import type { Database } from '@histograph/db';
import { toPostgresDate } from '@histograph/domain';
import { sql } from 'kysely';

/** A well documented fact that the map must show: data/reference-cases.json. */
export interface ReferenceCase {
  place: string;
  point: readonly [longitude: number, latitude: number];
  /** Astronomical year. */
  year: number;
  /** Address of the entity that holds the place, or of the realm that this one is part of. */
  entity: string;
}

/** The borders of the main source are this approximate, so a place may fall just outside. */
const TOLERANCE_METRES = 8000;

/**
 * The rules of docs/quality/process.md that the database does not already enforce.
 * An error throws; the warnings return for a person to look at them.
 */
export async function checkQuality(
  database: Database,
  referenceCases: readonly ReferenceCase[],
): Promise<string[]> {
  const errors = [
    ...(await list(
      database,
      sql`SELECT 'territory outside the planet: ' || slug AS message
        FROM territory_version t JOIN entity e ON e.id = entity_id
        WHERE NOT geom @ ST_MakeEnvelope(-180, -90, 180, 90, 4326)`,
    )),
    ...(await list(
      database,
      // The largest empire in history had 35.5 million km².
      sql`SELECT 'impossible area: ' || slug || ', ' || round(area_km2) || ' km²' AS message
        FROM territory_version t JOIN entity e ON e.id = entity_id
        WHERE area_km2 NOT BETWEEN 0.1 AND 40e6`,
    )),
    ...(await list(
      database,
      sql`SELECT 'published without a source: ' || slug AS message
        FROM territory_version t JOIN entity e ON e.id = entity_id
        WHERE t.status = 'published'
          AND NOT EXISTS (SELECT FROM citation WHERE territory_version_id = t.id)
        UNION ALL
        SELECT 'relation without a source: ' || id FROM entity_relation r
        WHERE NOT EXISTS (SELECT FROM citation WHERE entity_relation_id = r.id)`,
    )),
    ...(await list(
      database,
      sql`SELECT 'part of a state that did not exist: ' || s.slug || ' in ' || o.slug AS message
        FROM entity_relation r
        JOIN entity s ON s.id = subject_id JOIN entity o ON o.id = object_id
        WHERE type = 'part_of' AND NOT r.valid <@ (
          SELECT range_agg(valid) FROM territory_version WHERE entity_id = object_id
        )`,
    )),
    ...(await checkReferenceCases(database, referenceCases)),
  ];
  if (errors.length) {
    throw new Error(`${errors.length} errors in the data:\n${errors.slice(0, 20).join('\n')}`);
  }

  return [
    ...(await list(
      database,
      sql`SELECT slug || ' changes from ' || round(before) || ' to ' || round(area_km2) || ' km² in '
          || extract(year FROM lower(valid)) AS message
        FROM (
          SELECT entity_id, valid, area_km2, lag(area_km2) OVER w AS before,
            upper(lag(valid) OVER w) = lower(valid) AS follows
          FROM territory_version WHERE status = 'published'
          WINDOW w AS (PARTITION BY entity_id, hypothesis ORDER BY valid)
        ) t JOIN entity ON entity.id = entity_id
        WHERE follows AND greatest(before, area_km2) > 100000
          AND greatest(before, area_km2) > 10 * least(before, area_km2)
        ORDER BY 1`,
    )),
    ...(await list(
      database,
      sql`SELECT slug || ' disappears for ' || gap || ' years until ' || extract(year FROM lower(valid)) AS message
        FROM (
          SELECT entity_id, valid,
            round((lower(valid) - upper(lag(valid) OVER w)) / 365.2425) AS gap
          FROM territory_version WHERE status = 'published'
          WINDOW w AS (PARTITION BY entity_id, hypothesis ORDER BY valid)
        ) t JOIN entity ON entity.id = entity_id
        WHERE gap > 100 ORDER BY 1`,
    )),
  ];
}

async function checkReferenceCases(
  database: Database,
  cases: readonly ReferenceCase[],
): Promise<string[]> {
  const errors: string[] = [];
  for (const { place, point, year, entity } of cases) {
    const { rows } = await sql<{ slug: string }>`
      SELECT slug FROM territory_version t JOIN entity e ON e.id = entity_id
      WHERE t.status = 'published' AND valid @> ${toPostgresDate(year)}::date
        AND ST_DWithin(
          geom::geography, ST_MakePoint(${point[0]}, ${point[1]})::geography, ${TOLERANCE_METRES}
        )
    `.execute(database);
    const found = rows.map(({ slug }) => slug);
    if (!found.includes(entity)) {
      errors.push(
        `${place} should be in ${entity} in the year ${year}, not in ${found.join(', ') || 'nothing'}`,
      );
    }
  }
  return errors;
}

async function list(
  database: Database,
  query: ReturnType<typeof sql<{ message: string }>> | ReturnType<typeof sql>,
): Promise<string[]> {
  const { rows } = await query.execute(database);
  return (rows as { message: string }[]).map(({ message }) => message);
}
