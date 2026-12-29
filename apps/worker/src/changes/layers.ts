import type { Schema } from '@histograph/db';
import { type RawBuilder, sql, type Transaction } from 'kysely';

// Nothing of what a change replaces is deleted. Each version stays under the later ones, and shows
// in the years that they leave free. So undoing a change is deleting its versions and working out
// again what shows: the later ones stay, and what was under it comes back.

/** Works out which years of each version of its borders a state shows. */
export async function stackTerritories(tx: Transaction<Schema>, state: string): Promise<void> {
  await sql`
    UPDATE territory_version t SET shown = stacked.shown
    FROM (
      SELECT id, datemultirange(valid) - coalesce(range_agg(valid) OVER (
        ORDER BY layer DESC GROUPS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
      ), '{}') AS shown
      FROM territory_version
      WHERE entity_id = ${state} AND hypothesis = 'main' AND status = 'published'
    ) AS stacked
    WHERE stacked.id = t.id AND stacked.shown <> t.shown
  `.execute(tx);
}

/** The same with its names in each language. */
export async function stackNames(tx: Transaction<Schema>, entity: string): Promise<void> {
  await sql`
    UPDATE name_version n SET shown = stacked.shown
    FROM (
      SELECT lang, layer, datemultirange(valid) - coalesce(range_agg(valid) OVER (
        PARTITION BY lang ORDER BY layer DESC GROUPS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
      ), '{}') AS shown, valid
      FROM name_version WHERE entity_id = ${entity}
    ) AS stacked
    WHERE n.entity_id = ${entity} AND n.lang = stacked.lang AND n.layer = stacked.layer
      AND n.valid = stacked.valid AND stacked.shown <> n.shown
  `.execute(tx);
}

/** The last general name in each language is the one that counts. Without any, there is none. */
export async function stackGeneralNames(tx: Transaction<Schema>, entity: string): Promise<void> {
  await sql`
    UPDATE entity SET general_name_es = last.es, general_name_en = last.en
    FROM (
      SELECT (array_agg(name_es ORDER BY layer DESC) FILTER (WHERE name_es IS NOT NULL))[1] AS es,
        (array_agg(name_en ORDER BY layer DESC) FILTER (WHERE name_en IS NOT NULL))[1] AS en
      FROM general_name_version WHERE entity_id = ${entity}
    ) AS last
    WHERE id = ${entity}
  `.execute(tx);
}

/** The last colour of a state is the one that counts. */
export async function stackColours(tx: Transaction<Schema>, entity: string): Promise<void> {
  await sql`
    UPDATE entity SET hue = last.hue, shade = last.shade
    FROM (
      SELECT hue, shade FROM colour_version WHERE entity_id = ${entity} ORDER BY layer DESC LIMIT 1
    ) AS last
    WHERE id = ${entity}
  `.execute(tx);
}

/** The same with what its card says of it. Without any, there is none. */
export async function stackDescriptions(tx: Transaction<Schema>, entity: string): Promise<void> {
  await sql`
    UPDATE entity SET description = (
      SELECT description FROM description_version
      WHERE entity_id = ${entity} ORDER BY layer DESC LIMIT 1
    ) WHERE id = ${entity}
  `.execute(tx);
}

/** The same with whether it is a state or a region, and whether it is a culture. */
export async function stackKinds(tx: Transaction<Schema>, entity: string): Promise<void> {
  await sql`
    UPDATE entity SET kind = last.kind, is_culture = last.is_culture
    FROM (
      SELECT kind, is_culture FROM kind_version
      WHERE entity_id = ${entity} ORDER BY layer DESC LIMIT 1
    ) AS last
    WHERE id = ${entity}
  `.execute(tx);
}

const derived = (relation: RawBuilder<unknown>) => sql`(${relation}.attributes ? 'derived')`;

/**
 * The same with the relations that `which` chooses among the rows of `r`. A city is in one state
 * at a time, so any state that someone gives it covers the others. What a person says also covers
 * what comes from the borders, whenever they said it.
 */
export async function stackRelations(
  tx: Transaction<Schema>,
  which: RawBuilder<unknown>,
): Promise<void> {
  await sql`
    UPDATE entity_relation t SET shown = stacked.shown
    FROM (
      SELECT r.id, datemultirange(r.valid)
        * coalesce((SELECT datemultirange(valid) FROM city WHERE entity_id = r.subject_id), '{(,)}')
        - coalesce((
          SELECT range_agg(later.valid) FROM entity_relation later
          WHERE later.type = r.type AND later.subject_id IN (r.subject_id, r.object_id)
            AND (later.layer > r.layer OR (${derived(sql`r`)} AND NOT ${derived(sql`later`)}))
            AND CASE
              WHEN r.type = 'located_in' THEN later.subject_id = r.subject_id
                AND (later.holds OR later.object_id = r.object_id)
              ELSE (later.subject_id = r.subject_id AND later.object_id = r.object_id)
                OR (rt.both_ways AND later.subject_id = r.object_id AND later.object_id = r.subject_id)
            END
        ), '{}') AS shown
      FROM entity_relation r JOIN relation_type rt ON rt.code = r.type
      WHERE ${which}
    ) AS stacked
    WHERE stacked.id = t.id AND stacked.shown <> t.shown
  `.execute(tx);
}

/** The tables where the last version replaces the others whole, by what each version is of. */
const WHOLE = {
  city_version: sql`entity_id`,
  dispute_version: sql`dispute_id`,
  place_name_version: sql`place_name_id`,
  route_version: sql`route_id`,
  resource_version: sql`resource_id`,
  event_version: sql`event_id`,
  war_version: sql`war_id`,
  campaign_version: sql`campaign_id`,
  stage_version: sql`entity_id`,
};

/** Works out which version counts of what is not divided in years, such as a city or a route. */
export async function stackWhole(
  tx: Transaction<Schema>,
  table: keyof typeof WHOLE,
  id: string,
): Promise<void> {
  const versions = sql`${sql.table(table)}`;
  const own = sql`${WHOLE[table]} = ${id}`;
  // In two steps, because there cannot be two at any moment.
  await sql`UPDATE ${versions} SET current = false WHERE ${own} AND current`.execute(tx);
  await sql`
    UPDATE ${versions} SET current = true
    WHERE id = (SELECT id FROM ${versions} WHERE ${own} ORDER BY layer DESC LIMIT 1)
  `.execute(tx);
}
