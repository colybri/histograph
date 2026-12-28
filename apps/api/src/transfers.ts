import type { Database } from '@histograph/db';
import { toPostgresRange } from '@histograph/domain';
import { sql } from 'kysely';
import type { Viewer } from './auth.ts';
import { type Batch, findBatch } from './batches.ts';
import {
  type CommonInput,
  findId,
  nameOf,
  type StateChangeInput,
  saveRelationChange,
  saveStateChange,
} from './changes.ts';
import { badInput, fail } from './errors.ts';
import { type Period, toPeriod, years } from './period.ts';
import { inTransaction } from './transaction.ts';

export interface RegionTransferInput extends CommonInput {
  region: string;
  state: string;
  type: string;
}

/** The links that give a region to a state. Only one state at a time holds it in fact. */
const HELD = 'region_held_by';
const LINKS = [HELD, 'part_of', 'vassal_of', 'nominal_vassal_of'];

/** Someone has to look at each of them. */
const MAX_BORDERS = 200;

/**
 * Prepares all that changes when a region goes to another state: its earlier links end, the new one
 * starts, and its land goes from the borders of the ones that lose it to the ones that gain it.
 * They are drafts, so whoever asked can correct each one before sending them to review.
 */
export async function transferRegion(
  database: Database,
  viewer: Viewer,
  input: RegionTransferInput,
): Promise<Batch> {
  const { region, state, type, from, to, source, note } = input;
  const common = { from, to, source, note };
  if (!LINKS.includes(type)) throw badInput(`"${type}" does not give a region to a state`);
  const [regionId, stateId] = [
    await findId(database, region, 'region'),
    await findId(database, state, 'polity'),
  ];
  if (to < from) throw badInput('The last year is before the first');
  const valid = toPostgresRange(from, to);

  return inTransaction(database, async (transaction) => {
    const { rows } = await sql<{ name: string; drawn: boolean; same: boolean }>`
      SELECT concat_ws(' → ', ${nameOf(sql`${regionId}::uuid`)}, ${nameOf(sql`${stateId}::uuid`)}) AS name,
        EXISTS (
          SELECT FROM map_territory WHERE entity_id = ${regionId} AND valid && ${valid}::daterange
        ) AS drawn,
        coalesce((
          SELECT range_agg(period) @> ${valid}::daterange
          FROM entity_relation, LATERAL unnest(shown) AS period
          WHERE subject_id = ${regionId} AND object_id = ${stateId} AND type = ${type} AND holds
        ), false) AS same
    `.execute(transaction);
    const { name = '', drawn, same } = rows[0] ?? {};
    if (!drawn) throw fail('REGION_NOT_DRAWN', `"${region}" has no borders in those years`);
    if (same) throw fail('SAME_STATE', `"${region}" already has that link with "${state}"`);

    const { id } = await transaction
      .insertInto('change_batch')
      .values({
        ...{ name, format: 'transfer', status: 'done', content: null, member_id: viewer.id },
        ...{ api_key_id: null, idempotency_key: null },
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    let row = 0;
    const origin = () => ({ apiKeyId: null, batch: { id, row: ++row } });

    // Everything is read before saving, although drafts do not change the map.
    const links = await linksToEnd(transaction, regionId, stateId, type, valid);
    const borders = await bordersAfter(transaction, regionId, stateId, valid);
    for (const link of links) {
      const ended = { ...common, ...link, subject: region, holds: false };
      await saveRelationChange(transaction, viewer, null, ended, origin());
    }
    const started = { ...common, subject: region, type, object: state, holds: true };
    await saveRelationChange(transaction, viewer, null, started, origin());
    for (const change of borders) {
      await saveStateChange(transaction, viewer, null, { ...common, ...change }, origin());
    }
    const batch = await findBatch(transaction, id);
    if (!batch) throw new Error(`The batch ${id} has disappeared`);
    return batch;
  });
}

/**
 * The links that the new one replaces. Holding a region in fact only ends that someone else does:
 * it can still be part of another state.
 */
async function linksToEnd(
  database: Database,
  region: string,
  state: string,
  type: string,
  valid: string,
): Promise<(Period & { type: string; object: string })[]> {
  const { rows } = await sql<Period & { type: string; object: string }>`
    SELECT type, object, ${years(sql`valid`)} FROM (
      SELECT r.type, o.slug AS object,
        range_merge(range_agg(period * ${valid}::daterange)) AS valid
      FROM entity_relation r
      JOIN entity o ON o.id = r.object_id AND o.kind = 'polity' AND o.status = 'published'
      CROSS JOIN LATERAL unnest(r.shown) AS period
      WHERE r.subject_id = ${region} AND r.holds AND period && ${valid}::daterange
        AND r.type IN (${sql.join(type === HELD ? [HELD] : LINKS)})
        AND (r.type, r.object_id) <> (${type}, ${state}::uuid)
      GROUP BY r.type, o.slug
    ) AS link
    ORDER BY lower(valid), type, object
  `.execute(database);
  return rows.map(toPeriod);
}

type Borders = Period &
  Pick<StateChangeInput, 'borderPrecision' | 'composed' | 'borders'> & { slug: string };

/**
 * The borders of the states that lose or gain the region, one for each version that they and the
 * region have in those years. An empire goes with the states that are part of it, so nothing
 * changes for one that had the region through a member and has it through another.
 *
 * A state that would be left without any land is not among them.
 */
async function bordersAfter(
  database: Database,
  region: string,
  state: string,
  valid: string,
): Promise<Borders[]> {
  const { rows } = await sql<Omit<Borders, 'borders'> & { borders: string }>`
    WITH RECURSIVE had (id, years) AS (
      SELECT holder_id, datemultirange(h.valid) FROM holders_of(${region}, ${valid}::daterange) AS h
      WHERE holder_id IS NOT NULL
      UNION
      SELECT r.object_id, had.years * r.shown FROM had
      JOIN entity_relation r ON r.subject_id = had.id AND r.type = 'part_of' AND r.holds
      WHERE had.years && r.shown
    ), has (id, years) AS (
      SELECT ${state}::uuid, datemultirange(${valid}::daterange)
      UNION
      SELECT r.object_id, has.years * r.shown FROM has
      JOIN entity_relation r ON r.subject_id = has.id AND r.type = 'part_of' AND r.holds
      WHERE has.years && r.shown
    ), before AS (
      SELECT id, range_agg(period) AS years FROM had, LATERAL unnest(years) AS period GROUP BY id
    ), after AS (
      SELECT id, range_agg(period) AS years FROM has, LATERAL unnest(years) AS period GROUP BY id
    ), moved AS (
      SELECT id, false AS gains, before.years - coalesce(after.years, '{}') AS years
      FROM before LEFT JOIN after USING (id)
      UNION ALL
      SELECT id, true, after.years - coalesce(before.years, '{}')
      FROM after LEFT JOIN before USING (id)
    ), drawn AS (
      SELECT e.slug, gains, s.composed, s.border_precision, s.geom, land.geom AS region,
        unnest(moved.years * s.shown * land.shown) AS valid
      FROM moved JOIN entity e ON e.id = moved.id AND e.kind = 'polity' AND e.status = 'published'
      JOIN territory_version s ON s.entity_id = moved.id AND s.shown && moved.years
        AND s.hypothesis = 'main' AND s.status = 'published'
      JOIN territory_version land ON land.entity_id = ${region} AND land.shown && s.shown
        AND land.hypothesis = 'main' AND land.status = 'published'
    ), changed AS (
      SELECT drawn.*, (
        SELECT ST_Multi(ST_Collect(part.geom)) FROM ST_Dump(ST_CollectionExtract(ST_MakeValid(
          CASE WHEN gains THEN ST_Union(drawn.geom, region) ELSE ST_Difference(drawn.geom, region) END
        ), 3)) AS part
        -- The splinters that are left where two borders do not follow exactly the same line.
        WHERE NOT ST_Intersects(part.geom, region)
          OR ST_Area(part.geom::geography) > least(1e6, ST_Area(region::geography) / 100)
      ) AS result
      FROM drawn
    )
    SELECT slug, composed, border_precision AS "borderPrecision", ${years(sql`valid`)},
      ST_AsGeoJSON(result, 7) AS borders
    FROM changed
    WHERE result IS NOT NULL
      AND abs(ST_Area(result::geography) - ST_Area(geom::geography))
        > least(1e6, ST_Area(region::geography) / 100)
    ORDER BY gains, slug, valid
    LIMIT ${MAX_BORDERS + 1}
  `.execute(database);
  if (rows.length > MAX_BORDERS) {
    throw fail('TOO_MANY_BORDERS', 'The borders change too many times in those years');
  }
  return rows.map((row) => ({ ...toPeriod(row), borders: JSON.parse(row.borders) }));
}
