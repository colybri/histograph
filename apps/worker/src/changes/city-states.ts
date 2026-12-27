import type { Schema } from '@histograph/db';
import { type RawBuilder, sql, type Transaction } from 'kysely';
import { MAX_DISTANCE_METRES } from '../import/cities.ts';
import { cutRelations } from './replace.ts';

// When a border moves, only the cities that enter it or leave it change of state, and only if
// their state came from the borders: what a person has corrected stays.

const derived = sql`attributes ? 'derived'`;
const near = (geom: RawBuilder<unknown>, point: RawBuilder<unknown>) => sql`(
  ${geom} && ST_Expand(${point}, ${MAX_DISTANCE_METRES} / 111000.0 / greatest(cos(radians(ST_Y(${point}))), 0.1))
  AND ST_DWithin(${geom}::geography, ${point}::geography, ${MAX_DISTANCE_METRES})
)`;
/** The years in which someone said that the city was not in that state. */
const denied = (city: RawBuilder<unknown>, state: RawBuilder<unknown>) => sql`coalesce((
  SELECT range_agg(r.valid) FROM change_relation r JOIN change c ON c.id = r.change_id
  WHERE c.applied_at IS NOT NULL AND c.status = 'published' AND NOT holds AND type = 'located_in'
    AND entity_id = ${city} AND object_id = ${state}
), '{}')`;

/** The cities of the state that its new borders leave out. Another state can have them. */
export async function loseCities(
  tx: Transaction<Schema>,
  change: string,
  state: string,
  territory: string,
): Promise<void> {
  const lost = await sql<{ city: string; years: string }>`
    SELECT city.entity_id AS city, range_agg(r.valid * t.valid)::text AS years
    FROM territory_version t
    JOIN entity_relation r ON r.object_id = ${state} AND r.type = 'located_in' AND r.valid && t.valid
      AND ${derived}
    JOIN city ON city.entity_id = r.subject_id
    WHERE t.id = ${territory} AND NOT ${near(sql`t.geom`, sql`city.location`)}
    GROUP BY 1 ORDER BY 1
  `.execute(tx);
  for (const { city, years } of lost.rows) {
    await cutRelations(
      tx,
      change,
      sql`SELECT id, datemultirange(valid) * ${years}::datemultirange AS years FROM entity_relation
        WHERE subject_id = ${city} AND object_id = ${state} AND type = 'located_in' AND ${derived}
          AND valid && ${years}::datemultirange`,
    );
    await fillState(tx, change, city, sql`${years}::datemultirange`);
  }
}

/** The cities that its new borders surround, or almost, and the ones from before did not. */
export async function gainCities(
  tx: Transaction<Schema>,
  change: string,
  state: string,
  territory: string,
): Promise<void> {
  const gained = await sql<{ city: string; years: string }>`
    WITH candidate AS (
      SELECT city.entity_id AS city, location, ST_Intersects(t.geom, location) AS inside,
        datemultirange(t.valid * city.valid) - ${denied(sql`city.entity_id`, sql`${state}`)} AS years
      FROM territory_version t JOIN city ON city.valid && t.valid
      WHERE t.id = ${territory} AND ${near(sql`t.geom`, sql`location`)}
    ), free AS (
      SELECT city, years - coalesce((
        SELECT range_agg(valid) FROM entity_relation
        WHERE subject_id = city AND type = 'located_in'
          -- One that is only near does not take the city from another state.
          AND (NOT inside OR object_id = ${state} OR NOT ${derived})
      ), '{}') - coalesce((
        SELECT range_agg(valid) FROM old_border o
        WHERE CASE WHEN inside THEN ST_Intersects(o.geom, location)
          ELSE ${near(sql`o.geom`, sql`location`)} END
      ), '{}') AS years
      FROM candidate
    )
    SELECT city, years::text FROM free WHERE NOT isempty(years) ORDER BY city
  `.execute(tx);
  for (const { city, years } of gained.rows) {
    await cutRelations(
      tx,
      change,
      sql`SELECT id, datemultirange(valid) * ${years}::datemultirange AS years FROM entity_relation
        WHERE subject_id = ${city} AND type = 'located_in' AND valid && ${years}::datemultirange`,
    );
    await locate(
      tx,
      change,
      sql`SELECT ${city}::uuid AS city_id, ${state}::uuid AS state_id, ${years}::datemultirange AS years`,
    );
  }
}

/**
 * Finds the state of a city in the years in which it has none: the smallest one around it, which
 * is the member and not its empire, or else the nearest one.
 */
export async function fillState(
  tx: Transaction<Schema>,
  change: string,
  city: string,
  years: RawBuilder<unknown>,
): Promise<void> {
  await locate(
    tx,
    change,
    sql`
      WITH gap AS (
        SELECT entity_id AS city_id, location, ${years} * datemultirange(valid) - coalesce((
          SELECT range_agg(valid) FROM entity_relation
          WHERE subject_id = entity_id AND type = 'located_in'
        ), '{}') AS years
        FROM city WHERE entity_id = ${city}
      ), candidate AS (
        SELECT city_id, t.entity_id AS state_id,
          gap.years * datemultirange(t.valid) - ${denied(sql`city_id`, sql`t.entity_id`)} AS years,
          CASE WHEN ST_Intersects(t.geom, location) THEN 0
            ELSE ST_Distance(t.geom::geography, location::geography) END AS distance,
          area_km2, t.id
        FROM gap JOIN map_territory t ON t.valid && gap.years AND NOT composed
          AND ${near(sql`t.geom`, sql`location`)}
      )
      SELECT city_id, state_id, years - coalesce(range_agg(years) OVER (
        ORDER BY distance, area_km2, id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
      ), '{}') AS years
      FROM candidate
    `,
  );
}

/** Saves the state of the cities, citing where its borders come from. */
async function locate(
  tx: Transaction<Schema>,
  change: string,
  located: RawBuilder<unknown>,
): Promise<void> {
  await sql`
    WITH located AS (${located}), relation AS (
      SELECT gen_random_uuid() AS id, city_id, state_id, unnest(range_agg(period)) AS valid
      FROM located, LATERAL unnest(years) AS period GROUP BY city_id, state_id
    ), saved AS (
      INSERT INTO entity_relation (id, subject_id, object_id, type, valid, attributes, change_id)
      SELECT id, city_id, state_id, 'located_in', valid, '{"derived": true}', ${change} FROM relation
    )
    INSERT INTO citation (source_id, entity_relation_id, locator)
    SELECT DISTINCT c.source_id, r.id, 'Borders of ' || e.slug
    FROM relation r JOIN entity e ON e.id = r.state_id
    JOIN territory_version t ON t.entity_id = r.state_id AND t.valid && r.valid AND t.hypothesis = 'main'
    JOIN citation c ON c.territory_version_id = t.id
  `.execute(tx);
}
