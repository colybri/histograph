import type { Schema } from '@histograph/db';
import { type RawBuilder, sql, type Transaction } from 'kysely';

/** What was on the map before a change, whole and as it was imported. */
const REPLACED = 'replaced';

/** Takes a state off the map in those years. What is left before and after belongs to the change. */
export async function cutTerritories(
  tx: Transaction<Schema>,
  change: string,
  state: string,
  years: string,
): Promise<void> {
  const { rows } = await sql<{ id: string; valid: string; imported: boolean }>`
    SELECT id, valid::text, change_id IS NULL AS imported FROM territory_version
    WHERE entity_id = ${state} AND hypothesis = 'main' AND status = 'published'
      AND valid && ${years}::daterange
  `.execute(tx);
  for (const { id, valid, imported } of rows) {
    // What an earlier change drew does not wait for anyone: it only gives its borders to its rest.
    const aside = imported ? REPLACED : id;
    await sql`UPDATE territory_version SET hypothesis = ${aside} WHERE id = ${id}`.execute(tx);
    await sql`
      WITH rest AS (
        SELECT gen_random_uuid() AS id, years FROM unnest(
          datemultirange(${valid}::daterange) - datemultirange(${years}::daterange)
        ) AS years
      ), kept AS (
        INSERT INTO territory_version
          (id, entity_id, valid, geom, border_precision, composed, status, change_id)
        SELECT rest.id, entity_id, years, geom, border_precision, composed, status, ${change}
        FROM rest, territory_version t WHERE t.id = ${id}
        RETURNING id
      )
      INSERT INTO citation (source_id, territory_version_id, locator)
      SELECT source_id, kept.id, locator FROM kept, citation WHERE territory_version_id = ${id}
    `.execute(tx);
    if (!imported) await sql`DELETE FROM territory_version WHERE id = ${id}`.execute(tx);
  }
}

/** The same with relations. `cut` gives the id of each one and the years to take from it. */
export async function cutRelations(
  tx: Transaction<Schema>,
  change: string,
  cut: RawBuilder<unknown>,
): Promise<void> {
  await sql`
    WITH cut AS (${cut}), gone AS (
      DELETE FROM entity_relation r USING cut WHERE r.id = cut.id AND NOT isempty(cut.years)
      RETURNING r.*, cut.years
    ), cited AS (
      SELECT DISTINCT entity_relation_id, source_id, locator FROM citation
      WHERE entity_relation_id IN (SELECT id FROM cut)
    ), imported AS (
      INSERT INTO replaced_relation
        (id, subject_id, object_id, type, valid, attributes, import_batch_id, citations)
      SELECT id, subject_id, object_id, type, valid, attributes, import_batch_id, (
        SELECT coalesce(jsonb_agg(jsonb_build_object('source_id', source_id, 'locator', locator)), '[]')
        FROM cited WHERE entity_relation_id = gone.id
      )
      FROM gone WHERE change_id IS NULL
    ), rest AS (
      SELECT gen_random_uuid() AS id, gone.id AS old_id, subject_id, object_id, type, attributes,
        unnest(datemultirange(valid) - years) AS valid
      FROM gone
    ), saved AS (
      INSERT INTO entity_relation (id, subject_id, object_id, type, valid, attributes, change_id)
      SELECT id, subject_id, object_id, type, valid, attributes, ${change} FROM rest
    )
    INSERT INTO citation (source_id, entity_relation_id, locator)
    SELECT source_id, rest.id, locator FROM rest JOIN cited ON entity_relation_id = old_id
  `.execute(tx);
}

/** Leaves the tables of the map as the import left them. Every import needs it before it starts. */
export async function revertChanges(tx: Transaction<Schema>): Promise<void> {
  for (const statement of [
    sql`DELETE FROM entity_relation WHERE change_id IS NOT NULL`,
    sql`DELETE FROM territory_version WHERE change_id IS NOT NULL`,
    sql`DELETE FROM entity WHERE change_id IS NOT NULL`,
    sql`UPDATE territory_version SET hypothesis = 'main' WHERE hypothesis = ${REPLACED}`,
    sql`INSERT INTO entity_relation (id, subject_id, object_id, type, valid, attributes, import_batch_id)
      SELECT id, subject_id, object_id, type, valid, attributes, import_batch_id FROM replaced_relation`,
    sql`INSERT INTO citation (source_id, entity_relation_id, locator)
      SELECT (c ->> 'source_id')::uuid, id, c ->> 'locator'
      FROM replaced_relation, jsonb_array_elements(citations) AS c`,
    sql`DELETE FROM replaced_relation`,
    sql`DELETE FROM citation WHERE city_id IN (SELECT entity_id FROM replaced_city)`,
    sql`UPDATE city SET location = r.location, valid = r.valid, since = r.since
      FROM replaced_city r WHERE city.entity_id = r.entity_id`,
    sql`INSERT INTO citation (source_id, city_id, locator)
      SELECT (c ->> 'source_id')::uuid, entity_id, c ->> 'locator'
      FROM replaced_city, jsonb_array_elements(citations) AS c`,
    sql`DELETE FROM replaced_city`,
    sql`DELETE FROM source WHERE change_id IS NOT NULL`,
    sql`UPDATE change SET applied_at = NULL, problem = NULL
      WHERE applied_at IS NOT NULL OR problem IS NOT NULL`,
  ]) {
    await statement.execute(tx);
  }
}
