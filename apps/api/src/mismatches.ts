import type { Database } from '@histograph/db';
import { sql } from 'kysely';
import type { StateChange } from './changes.ts';
import { type Period, toPeriod, years } from './period.ts';

/** In those years, the borders of a change do not match what the map says of a region. */
export interface Mismatch extends Period {
  /** Of the region or, if it is the one that changes, of its state. */
  name: string;
  /** A region that is out of the borders of its state, or inside the ones of another. */
  problem: 'left_out' | 'of_another';
}

/** Borders from different sources never follow the same line. */
const TOLERANCE = 0.05;
const MAX_MISMATCHES = 20;

/**
 * Compares the borders of a change with the regions of the state or, if it is a region, with its
 * state. The links that go with it in the same transfer count as if they were on the map.
 */
export async function mismatchesOf(database: Database, { id }: StateChange): Promise<Mismatch[]> {
  const { rows } = await sql<Mismatch>`
    WITH own AS MATERIALIZED (
      SELECT c.entity_id AS id, e.kind, c.batch_id, t.valid, t.geom
      FROM change c JOIN change_territory t ON t.change_id = c.id JOIN entity e ON e.id = c.entity_id
      WHERE c.id = ${id}
    ), moved AS MATERIALIZED (
      SELECT c.entity_id AS region, r.object_id AS holder, r.valid
      FROM own JOIN change_batch b ON b.id = own.batch_id AND b.format = 'transfer'
      JOIN change c ON c.batch_id = b.id AND c.applied_at IS NULL
        AND c.status IN ('draft', 'review', 'published')
      JOIN change_relation r ON r.change_id = c.id AND r.holds
    ), land AS MATERIALIZED (
      -- A region that changes is compared with its new borders, and the others with the ones on the map.
      SELECT id AS region, valid, geom FROM own WHERE kind = 'region'
      UNION ALL
      SELECT t.entity_id, period * own.valid, t.geom
      FROM own JOIN territory_version t ON t.valid && own.valid
        AND t.hypothesis = 'main' AND t.status = 'published'
      JOIN entity e ON e.id = t.entity_id AND e.kind = 'region' AND e.status = 'published'
      CROSS JOIN LATERAL unnest(t.shown) AS period
      WHERE own.kind = 'polity' AND period && own.valid
    ), held AS MATERIALIZED (
      SELECT region, geom, holder_id AS holder, unnest(datemultirange(h.valid) - coalesce((
        SELECT range_agg(moved.valid) FROM moved WHERE moved.region = land.region
      ), '{}')) AS valid
      FROM land CROSS JOIN LATERAL holders_of(region, land.valid) AS h
      UNION ALL
      SELECT region, geom, holder, land.valid * moved.valid
      FROM land JOIN moved USING (region) WHERE land.valid && moved.valid
    ), compared AS (
      SELECT held.region AS other, 'left_out' AS problem, held.valid, held.geom AS region, own.geom AS state
      FROM own JOIN held ON held.holder = own.id
      UNION ALL
      SELECT held.holder, 'left_out', held.valid * period, held.geom, t.geom
      FROM own JOIN held ON held.region = own.id
      JOIN territory_version t ON t.entity_id = held.holder AND t.hypothesis = 'main'
        AND t.status = 'published'
      CROSS JOIN LATERAL unnest(t.shown) AS period
      WHERE held.valid && period
      UNION ALL
      SELECT held.region, 'of_another', held.valid, held.geom, own.geom
      FROM own JOIN held ON held.holder <> own.id AND held.geom && own.geom
      WHERE own.kind = 'polity' AND NOT EXISTS (
        -- An empire has the regions of its members, and a region can depend on two states.
        SELECT FROM entity_relation r
        WHERE r.object_id = own.id AND r.holds AND r.shown && held.valid AND (
          (r.subject_id = held.holder AND r.type = 'part_of')
          OR (r.subject_id = held.region
            AND r.type IN ('region_held_by', 'part_of', 'vassal_of', 'nominal_vassal_of')
            AND held.region NOT IN (SELECT region FROM moved))
        )
      )
    ), measured AS (
      SELECT other, problem, valid, ST_Area(ST_Intersection(region, state)::geography)
        / nullif(ST_Area(region::geography), 0) AS inside
      FROM compared
    ), wrong AS (
      SELECT other, problem, unnest(range_agg(valid)) AS valid FROM measured
      WHERE CASE problem WHEN 'left_out' THEN inside < 1 - ${TOLERANCE}::float8
        ELSE inside > ${TOLERANCE}::float8 END
      GROUP BY other, problem
    )
    SELECT problem, ${years(sql`valid`)}, coalesce((
      SELECT name FROM entity_name n WHERE n.entity_id = other AND lang IN ('es', 'en')
      ORDER BY lang DESC, valid DESC LIMIT 1
    ), (SELECT slug FROM entity WHERE id = other)) AS name
    FROM wrong ORDER BY lower(valid), name, problem LIMIT ${MAX_MISMATCHES}
  `.execute(database);
  return rows.map(toPeriod);
}
