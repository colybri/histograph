import { createHash } from 'node:crypto';
import type { Database, Schema } from '@histograph/db';
import { toPostgresRange } from '@histograph/domain';
import { sql, type Transaction } from 'kysely';
import { type Source, saveSource, stableId } from './source.ts';

/** data/contributions.json. Years are astronomical and both ends are included. */
export interface ContributionsFile {
  /** `texts` explains the dates and the extent, and `places` says where each place is. */
  sources: Record<'texts' | 'places', Source>;
  /** By their id in the source of places. */
  places: Record<string, { name: string; point: readonly number[] }>;
  states: Contribution[];
}

export interface Contribution {
  /** The one of a state that is already on the map adds years to it. */
  slug: string;
  es: string;
  en: string;
  wikidata: string;
  /** The article that explains it. */
  article: string;
  /** States of the main source that this one replaces while it lasts. */
  over?: string[];
  versions: {
    from: number;
    to: number;
    /** The land between its places, or a strip that joins them in order, such as a valley. */
    shape: 'area' | 'route';
    /** How far it goes around its places. */
    km: number;
    places: string[];
  }[];
}

/** What stays of the main source where a contribution replaces it: data, but not on the map. */
const REPLACED = 'main-source';

/**
 * Adds the states that the main source lacks. Nobody knows their borders, so each one is the land
 * around the places that its source names, without the sea nor what other states already hold.
 * It goes after the import of the main source, which would otherwise bring back what is replaced.
 */
export async function importContributions(
  database: Database,
  { sources, places, states }: ContributionsFile,
  ocean: Buffer,
): Promise<number> {
  const { features } = JSON.parse(ocean.toString()) as { features: { geometry: unknown }[] };

  return database.transaction().execute(async (tx) => {
    const texts = await saveSource(tx, sources.texts);
    const located = await saveSource(tx, sources.places);
    await sql`
      CREATE TEMP TABLE replaced_batch ON COMMIT DROP AS
      SELECT id FROM import_batch WHERE source_id = ${texts}
    `.execute(tx);
    await sql`
      WITH gone AS (
        DELETE FROM territory_version WHERE import_batch_id IN (SELECT id FROM replaced_batch)
        RETURNING entity_id
      )
      DELETE FROM entity e USING gone WHERE e.id = gone.entity_id AND NOT EXISTS (
        SELECT FROM territory_version t WHERE t.entity_id = e.id
          AND t.import_batch_id NOT IN (SELECT id FROM replaced_batch)
      )
    `.execute(tx);
    await sql`DELETE FROM import_batch WHERE id IN (SELECT id FROM replaced_batch)`.execute(tx);
    await tx
      .updateTable('territory_version')
      .set({ hypothesis: 'main' })
      .where('hypothesis', '=', REPLACED)
      .execute();
    const { id: batch } = await tx
      .insertInto('import_batch')
      .values({
        source_id: texts,
        checksum: createHash('sha256').update(JSON.stringify(states)).digest('hex'),
      })
      .returning('id')
      .executeTakeFirstOrThrow();

    await sql`TRUNCATE sea`.execute(tx);
    await sql`
      INSERT INTO sea
      SELECT ST_Subdivide(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(shape), 4326))) AS geom
      FROM unnest(${features.map(({ geometry }) => JSON.stringify(geometry))}::text[]) AS shape
    `.execute(tx);
    await sql`ANALYZE sea`.execute(tx);

    for (const state of states) {
      const entity = await saveEntity(tx, state);
      for (const { from, to, shape, km, places: ids } of state.versions) {
        const valid = toPostgresRange(from, to);
        for (const slug of state.over ?? []) await setAside(tx, slug, valid);
        const points = ids.map((id) => {
          const place = places[id];
          if (!place) throw new Error(`${state.slug}: there is no place ${id}`);
          return { id, ...place };
        });
        const { rows } = await sql<{ id: string }>`
          WITH place AS (
            SELECT ST_SetSRID(ST_MakePoint(x, y), 4326) AS point, position
            FROM unnest(
              ${points.map(({ point }) => point[0])}::float8[],
              ${points.map(({ point }) => point[1])}::float8[]
            ) WITH ORDINALITY AS p (x, y, position)
          ), skeleton AS (
            SELECT CASE
              WHEN count(*) = 1 THEN ST_Collect(point)
              WHEN ${shape} = 'route' THEN ST_MakeLine(point ORDER BY position)
              ELSE ST_ConvexHull(ST_Collect(point))
            END AS geom FROM place
          ), around AS (
            SELECT ST_Buffer(geom::geography, ${km * 1000})::geometry AS geom FROM skeleton
          ), taken AS (
            SELECT geom FROM sea
            UNION ALL
            SELECT geom FROM map_territory
            WHERE NOT composed AND valid && ${valid}::daterange AND entity_id <> ${entity}
          ), rest AS (
            SELECT ST_CollectionExtract(ST_Difference(a.geom, coalesce(
              (SELECT ST_Union(ST_MakeValid(t.geom)) FROM taken t WHERE ST_Intersects(t.geom, a.geom)),
              ST_GeomFromText('POLYGON EMPTY', 4326)
            )), 3) AS geom FROM around a
          )
          INSERT INTO territory_version
            (entity_id, valid, geom, border_precision, status, import_batch_id)
          SELECT ${entity}, ${valid}::daterange, ST_Multi(geom), 'approximate', 'published', ${batch}
          FROM rest WHERE NOT ST_IsEmpty(geom)
          RETURNING id
        `.execute(tx);
        const territory = rows[0]?.id;
        if (!territory) throw new Error(`${state.slug}: other states hold all of it in ${from}`);
        await tx
          .insertInto('citation')
          .values([
            { source_id: texts, territory_version_id: territory, locator: state.article },
            {
              source_id: located,
              territory_version_id: territory,
              locator: points.map(({ id, name }) => `${name} (${id})`).join(', '),
            },
          ])
          .execute();
      }
      await colour(tx, entity);
    }
    return states.length;
  });
}

async function saveEntity(tx: Transaction<Schema>, state: Contribution): Promise<string> {
  const { slug, es, en, wikidata } = state;
  const existing = await tx
    .selectFrom('entity')
    .select('id')
    .where('slug', '=', slug)
    .executeTakeFirst();
  if (existing) return existing.id;
  const id = stableId('contribution', slug);
  await tx
    .insertInto('entity')
    .values({ id, kind: 'polity', slug, wikidata_id: wikidata, status: 'published' })
    .execute();
  await tx
    .insertInto('name_version')
    .values([
      { entity_id: id, lang: 'es', name: es },
      { entity_id: id, lang: 'en', name: en },
    ])
    .execute();
  return id;
}

/** Keeps the territories of a state in those years as another hypothesis, with their citations. */
async function setAside(tx: Transaction<Schema>, slug: string, years: string): Promise<void> {
  const { rows } = await sql<{ id: string; valid: string }>`
    SELECT t.id, t.valid::text FROM territory_version t JOIN entity e ON e.id = t.entity_id
    WHERE e.slug = ${slug} AND t.hypothesis = 'main' AND t.valid && ${years}::daterange
  `.execute(tx);
  if (!rows.length) throw new Error(`${slug} has nothing to replace in ${years}`);
  for (const { id, valid } of rows) {
    await sql`
      UPDATE territory_version SET hypothesis = ${REPLACED},
        valid = valid * ${years}::daterange, shown = datemultirange(valid * ${years}::daterange)
      WHERE id = ${id}
    `.execute(tx);
    // Before and after those years, it is still on the map.
    await sql`
      WITH rest AS (
        SELECT gen_random_uuid() AS id, years FROM unnest(
          datemultirange(${valid}::daterange) - datemultirange(${years}::daterange)
        ) AS years
      ), kept AS (
        INSERT INTO territory_version
          (id, entity_id, valid, geom, border_precision, composed, status, import_batch_id)
        SELECT rest.id, entity_id, years, geom, border_precision, composed, status, import_batch_id
        FROM rest, territory_version t WHERE t.id = ${id}
        RETURNING id
      )
      INSERT INTO citation (source_id, territory_version_id, locator)
      SELECT source_id, kept.id, locator FROM kept, citation WHERE territory_version_id = ${id}
    `.execute(tx);
  }
}

/** One of the 12 hues that no neighbour has. */
export async function colour(tx: Transaction<Schema>, entity: string): Promise<void> {
  await sql`
    UPDATE entity SET hue = (
      SELECT hue FROM generate_series(0, 11) AS hue
      LEFT JOIN (
        SELECT coalesce(realm.hue, e.hue) AS used FROM map_territory own
        JOIN map_territory t ON t.entity_id <> own.entity_id AND t.valid && own.valid
          AND ST_DWithin(t.geom, own.geom, 3)
        JOIN entity e ON e.id = t.painted_as
        LEFT JOIN entity realm ON realm.id = t.realm_id
        WHERE own.entity_id = ${entity}
      ) AS near ON used = hue
      GROUP BY hue ORDER BY count(used), (hue * 5) % 12 LIMIT 1
    ) WHERE id = ${entity}
  `.execute(tx);
}
