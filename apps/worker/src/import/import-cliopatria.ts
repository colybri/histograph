import { createHash } from 'node:crypto';
import type { Database, Schema } from '@histograph/db';
import { toPostgresRange } from '@histograph/domain';
import { sql, type Transaction } from 'kysely';
import {
  CliopatriaReader,
  type CliopatriaRules,
  type ImportedTerritory,
  readRecords,
} from './cliopatria.ts';
import { assignColours } from './colours.ts';
import { checkQuality, type ReferenceCase } from './quality.ts';
import { type Source, saveSource, stableId } from './source.ts';

export interface ImportSummary {
  entities: number;
  territories: number;
  relations: number;
  warnings: string[];
}

const BATCH = 500;

/**
 * Replaces everything that came from Cliopatria before. It is one transaction, which also
 * checks the result: a file with errors leaves the database as it was.
 */
export async function importCliopatria(
  database: Database,
  source: Source,
  rules: CliopatriaRules,
  referenceCases: ReferenceCase[],
  file: Buffer,
): Promise<ImportSummary> {
  return database.transaction().execute(async (tx) => {
    const reader = new CliopatriaReader(rules);
    const id = (key: string) => stableId(source.code, key);

    const sourceId = await saveSource(tx, source);
    const { id: batchId } = await tx
      .insertInto('import_batch')
      .values({ source_id: sourceId, checksum: createHash('sha256').update(file).digest('hex') })
      .returning('id')
      .executeTakeFirstOrThrow();

    // The entities are only known at the end of the file, so the territories wait here.
    await sql`
      CREATE TEMP TABLE staged_territory (
        id uuid DEFAULT gen_random_uuid(), entity_id uuid, valid daterange, geom geometry,
        composed boolean, locator text
      ) ON COMMIT DROP
    `.execute(tx);
    let pending: ImportedTerritory[] = [];
    let territories = 0;
    const flush = async () => {
      if (!pending.length) return;
      await sql`
        INSERT INTO staged_territory (entity_id, valid, geom, composed, locator)
        SELECT entity_id, valid,
          ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(geojson), 4326)), 3)),
          composed, locator
        FROM unnest(
          ${pending.map((t) => id(t.entity))}::uuid[],
          ${pending.map((t) => toPostgresRange(t.from, t.to))}::daterange[],
          ${pending.map((t) => t.geometry)}::text[],
          ${pending.map((t) => t.composed)}::boolean[],
          ${pending.map((t) => t.locator)}::text[]
        ) AS t (entity_id, valid, geojson, composed, locator)
      `.execute(tx);
      territories += pending.length;
      pending = [];
    };
    for (const record of readRecords(file)) {
      const territory = reader.add(record);
      if (territory) pending.push(territory);
      if (pending.length >= BATCH) await flush();
    }
    await flush();
    if (!territories) throw new Error('The file has no territories');

    await sql`
      CREATE TEMP TABLE replaced_entity ON COMMIT DROP AS
      SELECT DISTINCT entity_id FROM territory_version
      JOIN import_batch ON import_batch.id = import_batch_id
      WHERE source_id = ${sourceId}
    `.execute(tx);
    const previous = tx
      .selectFrom('import_batch')
      .select('id')
      .where('source_id', '=', sourceId)
      .where('id', '<>', batchId);
    await tx.deleteFrom('territory_version').where('import_batch_id', 'in', previous).execute();
    await tx.deleteFrom('entity_relation').where('import_batch_id', 'in', previous).execute();

    const entities = reader.entities();
    // Addresses can move from one entity to another between versions of the file.
    await sql`
      UPDATE entity SET slug = 'replaced-' || id WHERE id IN (SELECT entity_id FROM replaced_entity)
    `.execute(tx);
    await sql`
      INSERT INTO entity (id, kind, slug, wikidata_id, status)
      SELECT *, 'published' FROM unnest(
        ${entities.map((e) => id(e.key))}::uuid[],
        ${entities.map((e) => e.kind)}::text[],
        ${entities.map((e) => e.slug)}::text[],
        ${entities.map((e) => e.wikidataId)}::text[]
      )
      ON CONFLICT (id) DO UPDATE SET
        kind = excluded.kind, slug = excluded.slug, wikidata_id = excluded.wikidata_id
    `.execute(tx);
    await sql`
      DELETE FROM name_version WHERE lang = 'en' AND entity_id = ANY(${entities.map((e) => id(e.key))}::uuid[])
    `.execute(tx);
    await sql`
      INSERT INTO name_version (entity_id, lang, name)
      SELECT entity_id, 'en', name FROM unnest(
        ${entities.map((e) => id(e.key))}::uuid[], ${entities.map((e) => e.name)}::text[]
      ) AS n (entity_id, name)
    `.execute(tx);
    await sql`
      INSERT INTO territory_version
        (id, entity_id, valid, geom, border_precision, composed, status, import_batch_id)
      SELECT id, entity_id, valid, geom, 'approximate', composed, 'published', ${batchId}
      FROM staged_territory
    `.execute(tx);
    await sql`
      INSERT INTO citation (source_id, territory_version_id, locator)
      SELECT ${sourceId}, id, locator FROM staged_territory
    `.execute(tx);

    const relations = reader.relations();
    await sql`
      WITH relation AS (
        SELECT gen_random_uuid() AS id, r.* FROM unnest(
          ${relations.map((r) => id(r.subject))}::uuid[],
          ${relations.map((r) => id(r.object))}::uuid[],
          ${relations.map((r) => r.type)}::text[],
          ${relations.map((r) => toPostgresRange(r.from, r.to))}::daterange[],
          ${relations.map((r) => r.locator)}::text[]
        ) AS r (subject_id, object_id, type, valid, locator)
      ), saved AS (
        INSERT INTO entity_relation (id, subject_id, object_id, type, valid, import_batch_id)
        SELECT id, subject_id, object_id, type, valid, ${batchId} FROM relation
        RETURNING id
      )
      INSERT INTO citation (source_id, entity_relation_id, locator)
      SELECT ${sourceId}, id, locator FROM relation JOIN saved USING (id)
    `.execute(tx);

    // Entities that this version of the file no longer has.
    await sql`
      DELETE FROM entity WHERE id IN (SELECT entity_id FROM replaced_entity)
        AND NOT EXISTS (SELECT FROM territory_version WHERE entity_id = entity.id)
    `.execute(tx);
    await tx.deleteFrom('import_batch').where('id', 'in', previous).execute();

    await sql`ANALYZE entity, territory_version, entity_relation`.execute(tx);
    await colourEntities(tx);
    const warnings = await checkQuality(tx, referenceCases);
    return {
      entities: entities.length,
      territories,
      relations: relations.length,
      warnings,
    };
  });
}

/** The members of a realm share its hue and differ in shade. */
async function colourEntities(tx: Transaction<Schema>): Promise<void> {
  await sql`
    CREATE TEMP TABLE drawn ON COMMIT DROP AS
    SELECT entity_id, coalesce(realm_id, entity_id) AS owner_id, valid,
      ST_MakeValid(ST_Simplify(geom, 0.05)) AS geom
    FROM map_territory
    WHERE NOT composed
  `.execute(tx);
  await sql`CREATE INDEX ON drawn USING gist (geom, valid)`.execute(tx);
  await sql`ANALYZE drawn`.execute(tx);
  const { rows } = await sql<{ a: string; b: string; ownerA: string; ownerB: string; n: number }>`
    SELECT a.entity_id AS a, b.entity_id AS b,
      a.owner_id AS "ownerA", b.owner_id AS "ownerB", count(*)::int AS n
    FROM drawn a JOIN drawn b
      ON a.entity_id < b.entity_id AND a.valid && b.valid AND a.geom && b.geom
      AND ST_Intersects(a.geom, b.geom)
    GROUP BY 1, 2, 3, 4 ORDER BY 1, 2, 3, 4
  `.execute(tx);

  const entities = await tx.selectFrom('entity').select('id').orderBy('id').execute();
  const ids = entities.map(({ id }) => id);
  const hues = assignColours(
    ids,
    rows.filter((r) => r.ownerA !== r.ownerB).map((r) => [r.ownerA, r.ownerB, r.n]),
    12,
  );
  const shades = assignColours(
    ids,
    rows.filter((r) => r.ownerA === r.ownerB).map((r) => [r.a, r.b, r.n]),
    3,
  );
  await sql`
    UPDATE entity SET hue = c.hue, shade = c.shade
    FROM unnest(
      ${ids}::uuid[], ${ids.map((id) => hues.get(id))}::int[], ${ids.map((id) => shades.get(id))}::int[]
    ) AS c (id, hue, shade)
    WHERE entity.id = c.id
  `.execute(tx);
}
