import type { Schema } from '@histograph/db';
import { type RawBuilder, sql, type Transaction } from 'kysely';
import { stackRelations } from './layers.ts';

/** The coasts of the main source are smoothed, and leave out many ports by more than its borders. */
const MAX_DISTANCE_METRES = 20_000;

/** The relations that give a region to a state, or to another region. */
export const HOLDING = [
  ...['region_held_by', 'part_of', 'vassal_of', 'nominal_vassal_of', 'region_inside'],
];

/** A box in degrees that holds the circle, to use the index. */
const around = (point: RawBuilder<unknown>) =>
  sql`ST_Expand(${point}, ${MAX_DISTANCE_METRES} / 111000.0 / greatest(cos(radians(ST_Y(${point}))), 0.1))`;

/** Something, and the regions that depend on it, however far. */
const below = (entity: string) => sql`
  WITH RECURSIVE down (id) AS (
    SELECT ${entity}::uuid
    UNION
    SELECT r.subject_id FROM down JOIN entity_relation r ON r.object_id = down.id
    JOIN entity e ON e.id = r.subject_id AND e.kind = 'region'
    WHERE r.type IN (${sql.join(HOLDING)})
  )
  SELECT id FROM down
`;

/**
 * Starts a list of cities to locate. Several changes add theirs, and `locateCities` works out all
 * of them at once at the end, because where each city is depends only on the borders that are left.
 *
 * With `every`, it locates them all, without looking for the ones of each change. A row without a
 * city says so.
 */
export async function trackCities(tx: Transaction<Schema>, every = false): Promise<void> {
  await sql`
    CREATE TEMP TABLE touched (city_id uuid, years datemultirange) ON COMMIT DROP
  `.execute(tx);
  if (every) await sql`INSERT INTO touched VALUES (NULL, '{}')`.execute(tx);
}

/**
 * The cities whose state can depend on the borders that a change gives to a state, in its years.
 * It has to be asked while the change is on the map: after applying it, and before undoing it.
 */
export async function findAffected(
  tx: Transaction<Schema>,
  state: string,
  years: string,
): Promise<void> {
  await sql`
    INSERT INTO touched
    WITH region AS MATERIALIZED (
      SELECT geom FROM territory_version JOIN entity e ON e.id = entity_id AND e.kind = 'region'
    ), near AS MATERIALIZED (
      SELECT DISTINCT city.entity_id AS city_id, location, city.valid
      FROM territory_version t JOIN city ON t.geom && ${around(sql`location`)}
      WHERE t.entity_id IN (${below(state)}) AND t.hypothesis = 'main'
        AND t.valid && ${years}::daterange AND city.valid && ${years}::daterange
    )
    -- One that a region has had goes whole, to know again which borders its state comes from.
    SELECT city_id, datemultirange(CASE
      WHEN EXISTS (SELECT FROM region WHERE ST_Intersects(geom, location)) THEN valid
      ELSE valid * ${years}::daterange
    END) AS years
    FROM near WHERE NOT EXISTS (SELECT FROM touched WHERE city_id IS NULL)
  `.execute(tx);
}

/** One city, or all of them, with all their years. */
export async function affect(tx: Transaction<Schema>, city?: string): Promise<void> {
  await sql`
    INSERT INTO touched SELECT entity_id, datemultirange(valid) FROM city
    WHERE ${city ?? null}::uuid IS NULL OR entity_id = ${city ?? null}
  `.execute(tx);
}

/**
 * Works out from the borders the state of the affected cities in their years, and forgets which
 * ones they were. A city belongs to the states whose borders surround it. If a change has just put
 * it inside one, only to that one. If there is none, to the one that has the region around it, and
 * if there is no region either, to the nearest state that is not too far.
 *
 * It depends only on the borders and not on how they came to be, so undoing a change leaves the
 * cities as they were.
 */
export async function locateCities(tx: Transaction<Schema>): Promise<void> {
  await sql`
    INSERT INTO touched SELECT entity_id, datemultirange(valid) FROM city
    WHERE EXISTS (SELECT FROM touched WHERE city_id IS NULL)
  `.execute(tx);
  await sql`
    CREATE TEMP TABLE affected ON COMMIT DROP AS
    SELECT city_id, location, range_agg(period * city.valid) AS years
    FROM touched JOIN city ON entity_id = city_id, LATERAL unnest(years) AS period
    WHERE period && city.valid GROUP BY city_id, location
  `.execute(tx);
  // Whole empires have too many vertices to look for one point in them.
  await sql`
    CREATE TEMP TABLE piece ON COMMIT DROP AS
    SELECT t.id, entity_id, valid, shown, ST_Subdivide(geom, 128) AS geom
    FROM territory_version t JOIN entity e ON e.id = entity_id
    WHERE hypothesis = 'main' AND t.status = 'published' AND e.status = 'published'
      AND e.kind = 'polity' AND NOT composed
      AND valid && (SELECT range_agg(y) FROM affected, LATERAL unnest(years) AS y)
      AND EXISTS (SELECT FROM affected WHERE geom && ${around(sql`location`)})
  `.execute(tx);
  await sql`CREATE INDEX ON piece USING gist (geom)`.execute(tx);
  await sql`CREATE INDEX ON affected (city_id)`.execute(tx);
  // Without it the database looks at every piece for every city.
  await sql`ANALYZE piece, affected`.execute(tx);

  await sql`
    CREATE TEMP TABLE surrounded ON COMMIT DROP AS
    SELECT DISTINCT city_id, p.id, p.entity_id AS state_id, p.shown * years AS years
    FROM affected JOIN piece p ON ST_Intersects(p.geom, location) AND p.valid && years
  `.execute(tx);
  await sql`ANALYZE surrounded`.execute(tx);
  await takeGained(tx);
  await sql`
    CREATE TEMP TABLE located ON COMMIT DROP AS
    SELECT city_id, state_id, state_id AS borders_of, years FROM surrounded WHERE NOT isempty(years)
  `.execute(tx);
  await sql`CREATE INDEX ON located (city_id)`.execute(tx);
  await sql`
    CREATE TEMP TABLE alone ON COMMIT DROP AS
    SELECT * FROM (
      SELECT city_id, location, years - coalesce((
        SELECT range_agg(period) FROM located l, LATERAL unnest(l.years) AS period
        WHERE l.city_id = affected.city_id
      ), '{}') AS years
      FROM affected
    ) AS rest WHERE NOT isempty(years)
  `.execute(tx);
  await sql`ANALYZE alone`.execute(tx);
  // A composed empire is not among the pieces, so its regions are what says where it is.
  await sql`
    CREATE TEMP TABLE regional ON COMMIT DROP AS
    -- The regions first, because they are few, and looking for a city in borders is slow.
    WITH region AS MATERIALIZED (
      SELECT entity_id, shown, geom FROM territory_version t JOIN entity e ON e.id = entity_id
      WHERE hypothesis = 'main' AND t.status = 'published'
        AND e.kind = 'region' AND e.status = 'published'
    ), around AS MATERIALIZED (
      SELECT city_id, entity_id AS region_id, alone.years, period
      FROM alone JOIN region ON ST_Intersects(geom, location)
      CROSS JOIN LATERAL unnest(shown) AS period
      WHERE alone.years && period
    ), held AS MATERIALIZED (
      -- Once for each region, and not for each of its cities.
      SELECT region_id, period, valid, holder_id
      FROM (SELECT DISTINCT region_id, period FROM around) AS one,
        LATERAL holders_of(region_id, period)
    )
    SELECT city_id, holder_id AS state_id, region_id, years * datemultirange(valid) AS years
    FROM around JOIN held USING (region_id, period)
    WHERE years && valid
  `.execute(tx);
  await sql`
    INSERT INTO located
    SELECT city_id, state_id, region_id, years FROM regional WHERE state_id IS NOT NULL
  `.execute(tx);
  await sql`
    UPDATE alone SET years = alone.years - held.years
    FROM (
      SELECT city_id, range_agg(period) AS years FROM regional, LATERAL unnest(years) AS period
      GROUP BY city_id
    ) AS held WHERE held.city_id = alone.city_id
  `.execute(tx);
  await sql`
    WITH near AS (
      SELECT city_id, p.entity_id AS state_id, alone.years * p.shown AS years,
        min(ST_Distance(p.geom::geography, location::geography)) AS distance
      FROM alone JOIN piece p ON p.shown && alone.years AND p.geom && ${around(sql`location`)}
      GROUP BY 1, 2, 3
    )
    INSERT INTO located
    SELECT city_id, state_id, state_id, years - coalesce(range_agg(years) OVER (
      PARTITION BY city_id ORDER BY distance GROUPS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
    ), '{}')
    FROM near WHERE distance <= ${MAX_DISTANCE_METRES}
  `.execute(tx);
  await save(tx);
  await stackRelations(tx, sql`r.subject_id IN (SELECT city_id FROM affected)`);
  await sql`DROP TABLE touched, affected, piece, surrounded, located, alone, regional`.execute(tx);
}

/**
 * When the borders of a change surround a city that the state did not have before, it leaves the
 * others that surround it, although nobody has corrected their borders yet. With several, the last
 * change wins. A state that someone has denied to the city takes it from nobody.
 */
async function takeGained(tx: Transaction<Schema>): Promise<void> {
  await sql`
    WITH contested AS (
      SELECT city_id FROM surrounded JOIN territory_version USING (id) WHERE layer > 0
      GROUP BY city_id
    ), version AS (
      SELECT s.city_id, t.entity_id, t.valid,
        -- The cities of an empire belong to its members, so what it had whole comes last.
        CASE WHEN composed THEN -1 ELSE t.layer END AS layer,
        EXISTS (SELECT FROM surrounded WHERE city_id = s.city_id AND id = t.id)
          OR (composed AND ST_Intersects(t.geom, a.location)) AS inside
      FROM (SELECT DISTINCT city_id, state_id FROM surrounded JOIN contested USING (city_id)) AS s
      JOIN affected a USING (city_id)
      JOIN territory_version t ON t.entity_id = s.state_id
        AND t.hypothesis = 'main' AND t.status = 'published'
    ), denied AS (
      SELECT subject_id AS city_id, object_id AS entity_id, valid FROM entity_relation
      WHERE type = 'located_in' AND NOT holds AND subject_id IN (SELECT city_id FROM contested)
    ), bound AS (
      SELECT city_id, unnest(ARRAY[lower(valid), upper(valid)]) AS day FROM version
      UNION SELECT city_id, unnest(ARRAY[lower(valid), upper(valid)]) FROM denied
    ), slice AS (
      SELECT city_id, daterange(day, lead(day) OVER (PARTITION BY city_id ORDER BY day)) AS period
      FROM bound
    ), held AS (
      -- Since which layer the state has had the city without a break.
      SELECT city_id, period, entity_id,
        min(layer) FILTER (WHERE inside AND layer > coalesce(left_out, -2)) AS since
      FROM (
        SELECT v.*, period, max(layer) FILTER (WHERE NOT inside)
          OVER (PARTITION BY v.city_id, period, entity_id) AS left_out
        FROM version v JOIN slice ON slice.city_id = v.city_id AND v.valid @> period
        WHERE NOT upper_inf(period)
      ) AS layered
      WHERE NOT EXISTS (
        SELECT FROM denied d WHERE d.city_id = layered.city_id
          AND d.entity_id = layered.entity_id AND d.valid @> period
      )
      GROUP BY city_id, period, entity_id, left_out
    ), lost AS (
      SELECT city_id, entity_id AS state_id, range_agg(period) AS years
      FROM (
        SELECT *, max(since) OVER (PARTITION BY city_id, period) AS last FROM held
      ) AS compared
      WHERE since < last GROUP BY city_id, entity_id
    )
    UPDATE surrounded s SET years = s.years - lost.years
    FROM lost WHERE s.city_id = lost.city_id AND s.state_id = lost.state_id
  `.execute(tx);
}

/** The states of the affected cities, citing where their borders come from. */
async function save(tx: Transaction<Schema>): Promise<void> {
  await sql`
    INSERT INTO located
    SELECT city_id, object_id, object_id, datemultirange(valid) - years
    FROM entity_relation JOIN affected ON subject_id = city_id
    WHERE type = 'located_in' AND attributes ? 'derived'
      -- What it had out of its life, when its dates have changed.
      AND years <> (SELECT datemultirange(valid) FROM city WHERE entity_id = city_id)
  `.execute(tx);
  await sql`
    DELETE FROM entity_relation USING affected
    WHERE subject_id = city_id AND type = 'located_in' AND attributes ? 'derived'
  `.execute(tx);
  await sql`
    WITH relation AS (
      SELECT gen_random_uuid() AS id, city_id, state_id, unnest(range_agg(period)) AS valid
      FROM located, LATERAL unnest(years) AS period
      GROUP BY city_id, state_id
    ), saved AS (
      INSERT INTO entity_relation (id, subject_id, object_id, type, valid, shown, attributes)
      SELECT id, city_id, state_id, 'located_in', valid, '{}', '{"derived": true}' FROM relation
      RETURNING id
    )
    INSERT INTO citation (source_id, entity_relation_id, locator)
    SELECT DISTINCT c.source_id, r.id, 'Borders of ' || e.slug
    FROM saved JOIN relation r USING (id)
    JOIN located l ON l.city_id = r.city_id AND l.state_id = r.state_id AND l.years && r.valid
    JOIN entity e ON e.id = l.borders_of
    JOIN territory_version t ON t.entity_id = l.borders_of AND t.shown && r.valid
      AND t.hypothesis = 'main'
    JOIN citation c ON c.territory_version_id = t.id
  `.execute(tx);
}
