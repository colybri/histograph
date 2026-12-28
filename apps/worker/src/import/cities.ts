import { createHash } from 'node:crypto';
import type { Database, Schema } from '@histograph/db';
import { toPostgresRange } from '@histograph/domain';
import { sql, type Transaction } from 'kysely';
import { affect, locateCities, trackCities } from '../changes/city-states.ts';
import { stackRelations } from '../changes/layers.ts';
import { toSlug } from './cliopatria.ts';
import { type Source, saveSource, stableId } from './source.ts';

/** data/cities.json. Years are astronomical and both ends are included. */
export interface CitiesFile {
  sources: { wikidata: Source; pleiades: Source };
  cities: City[];
  /** Taken from Wikidata. Both ids are its own. */
  capitals: { city: string; state: string; from?: number; to?: number }[];
  /** Where the borders of the map give the wrong state. They replace it in those years. */
  corrections: {
    city: string;
    /** Address of the state, or null if it belonged to none. */
    state: string | null;
    from: number;
    to: number;
    source: Source;
    locator: string;
  }[];
}

export interface City {
  /** In Wikidata. */
  id: string;
  en: string;
  es: string;
  point: number[];
  from: number;
  to: number;
  since: string;
  /** The person, the place or the city that `since` talks about, in its source. */
  evidence: string;
  prominence: number;
  /** The names that it had only for some time. */
  names?: { en: string; es: string; from: number; to: number }[];
}

export interface CitiesSummary {
  cities: number;
  warnings: string[];
}

/**
 * Replaces the cities, and works out the state of each one from the borders of every year. It goes
 * after the import of the territories, whose changes would otherwise not reach the cities.
 */
export async function importCities(
  database: Database,
  { sources, cities, capitals, corrections }: CitiesFile,
): Promise<CitiesSummary> {
  return database.transaction().execute(async (tx) => {
    const id = (city: string) => stableId('city', city);
    const wikidata = await saveSource(tx, sources.wikidata);
    const pleiades = await saveSource(tx, sources.pleiades);
    const checksum = createHash('sha256').update(JSON.stringify({ cities, capitals, corrections }));
    const { id: batch } = await tx
      .insertInto('import_batch')
      .values({ source_id: wikidata, checksum: checksum.digest('hex') })
      .returning('id')
      .executeTakeFirstOrThrow();

    await sql`
      CREATE TEMP TABLE replaced_batch ON COMMIT DROP AS
      SELECT DISTINCT import_batch_id AS id FROM city_version WHERE import_batch_id IS NOT NULL
    `.execute(tx);
    await sql`DELETE FROM entity WHERE kind = 'city'`.execute(tx);
    await sql`DELETE FROM import_batch WHERE id IN (SELECT id FROM replaced_batch)`.execute(tx);

    const slugs = citySlugs(cities);
    await sql`
      INSERT INTO entity (id, kind, slug, wikidata_id, status)
      SELECT id, 'city', slug, wikidata_id, 'published' FROM unnest(
        ${cities.map((c) => id(c.id))}::uuid[], ${slugs}::text[], ${cities.map((c) => c.id)}::text[]
      ) AS c (id, slug, wikidata_id)
    `.execute(tx);
    await sql`
      INSERT INTO city_version
        (id, entity_id, location, valid, since, prominence, import_batch_id)
      SELECT id, id, ST_SetSRID(ST_MakePoint(longitude, latitude), 4326), valid, since, prominence, ${batch}
      FROM unnest(
        ${cities.map((c) => id(c.id))}::uuid[],
        ${cities.map((c) => c.point[0])}::float8[],
        ${cities.map((c) => c.point[1])}::float8[],
        ${cities.map((c) => toPostgresRange(c.from, c.to))}::daterange[],
        ${cities.map((c) => c.since)}::text[],
        ${cities.map((c) => c.prominence)}::int[]
      ) AS c (id, longitude, latitude, valid, since, prominence)
    `.execute(tx);
    await sql`
      INSERT INTO citation (source_id, city_version_id, locator)
      SELECT CASE since WHEN 'occupied' THEN ${pleiades}::uuid ELSE ${wikidata}::uuid END, id, evidence
      FROM unnest(
        ${cities.map((c) => id(c.id))}::uuid[],
        ${cities.map((c) => c.since)}::text[],
        ${cities.map((c) => c.evidence)}::text[]
      ) AS c (id, since, evidence)
    `.execute(tx);
    await saveNames(tx, cities, id);
    await trackCities(tx);
    await affect(tx);
    await locateCities(tx);
    await correct(tx, batch, corrections, id);
    await sql`ANALYZE entity, name_version, city_version, entity_relation, citation`.execute(tx);
    await saveCapitals(tx, batch, wikidata, capitals, id);

    const { rows } = await sql<{ message: string }>`
      SELECT slug || ' is never inside a state' AS message FROM entity e
      WHERE kind = 'city' AND NOT EXISTS (
        SELECT FROM map_relation WHERE subject_id = e.id AND type = 'located_in'
      ) ORDER BY slug
    `.execute(tx);
    return { cities: cities.length, warnings: rows.map(({ message }) => message) };
  });
}

/** They end in "-city", because many states have the name of theirs. The best known one goes first. */
export function citySlugs(cities: readonly Pick<City, 'id' | 'en' | 'prominence'>[]): string[] {
  const taken = new Map<string, string>();
  for (const { id, en } of cities.toSorted((a, b) => b.prominence - a.prominence)) {
    const base = `${toSlug(en)}-city`;
    taken.set(taken.has(base) ? `${base}-${id.toLowerCase()}` : base, id);
  }
  const byId = new Map([...taken].map(([slug, id]) => [id, slug]));
  return cities.map(({ id }) => byId.get(id) ?? '');
}

/** The usual name fills the years that no other one takes. */
async function saveNames(
  tx: Transaction<Schema>,
  cities: readonly City[],
  id: (city: string) => string,
): Promise<void> {
  const rows = cities.flatMap((city) =>
    (['en', 'es'] as const).flatMap((lang) => [
      { city: id(city.id), lang, name: city[lang], valid: null },
      ...(city.names ?? []).map((name) => ({
        city: id(city.id),
        lang,
        name: name[lang],
        valid: toPostgresRange(name.from, name.to),
      })),
    ]),
  );
  await sql`
    WITH named AS (
      SELECT * FROM unnest(
        ${rows.map((r) => r.city)}::uuid[], ${rows.map((r) => r.lang)}::text[],
        ${rows.map((r) => r.name)}::text[], ${rows.map((r) => r.valid)}::daterange[]
      ) AS n (entity_id, lang, name, valid)
    )
    INSERT INTO name_version (entity_id, lang, name, valid)
    SELECT entity_id, lang, name, valid FROM named WHERE valid IS NOT NULL
    UNION ALL
    SELECT entity_id, lang, name, unnest('{(,)}'::datemultirange - coalesce((
      SELECT range_agg(valid) FROM named other
      WHERE other.entity_id = named.entity_id AND other.lang = named.lang AND other.valid IS NOT NULL
    ), '{}'))
    FROM named WHERE valid IS NULL
  `.execute(tx);
}

async function correct(
  tx: Transaction<Schema>,
  batch: string,
  corrections: CitiesFile['corrections'],
  id: (city: string) => string,
): Promise<void> {
  for (const { city, state, from, to, source, locator } of corrections) {
    const valid = toPostgresRange(from, to);
    const sourceId = await saveSource(tx, source);
    if (state !== null) {
      await tx
        .selectFrom('entity')
        .select('id')
        .where('slug', '=', state)
        .executeTakeFirstOrThrow(
          () => new Error(`There is no state "${state}" to correct ${city}`),
        );
    }
    // With no state, it says that the city was in none of the ones that its borders give.
    await sql`
      WITH relation AS (
        SELECT gen_random_uuid() AS id, e.id AS state_id, ${valid}::daterange AS valid
        FROM entity e WHERE slug = ${state}
        UNION ALL
        SELECT gen_random_uuid(), object_id, valid * ${valid}::daterange FROM entity_relation
        WHERE ${state}::text IS NULL AND subject_id = ${id(city)} AND type = 'located_in'
          AND attributes ? 'derived' AND valid && ${valid}::daterange
      ), saved AS (
        INSERT INTO entity_relation
          (id, subject_id, object_id, type, valid, shown, holds, import_batch_id)
        SELECT id, ${id(city)}, state_id, 'located_in', valid, '{}', ${state !== null}, ${batch}
        FROM relation
      )
      INSERT INTO citation (source_id, entity_relation_id, locator)
      SELECT ${sourceId}, id, ${locator} FROM relation
    `.execute(tx);
    await stackRelations(tx, sql`r.subject_id = ${id(city)}`);
  }
}

/** Only while the city was in that state, or in a member of it. */
async function saveCapitals(
  tx: Transaction<Schema>,
  batch: string,
  source: string,
  capitals: CitiesFile['capitals'],
  id: (city: string) => string,
): Promise<void> {
  await sql`
    WITH claim AS (
      SELECT city_id, e.id AS state_id, c.valid, c.state FROM unnest(
        ${capitals.map((c) => id(c.city))}::uuid[],
        ${capitals.map((c) => c.state)}::text[],
        ${capitals.map((c) => toPostgresRange(c.from ?? -3999, c.to ?? 9998))}::daterange[]
      ) AS c (city_id, state, valid)
      JOIN entity e ON e.wikidata_id = c.state AND e.kind = 'polity'
    ), inside AS (
      SELECT claim.city_id, claim.state_id, claim.state, claim.valid * r.valid AS valid
      FROM claim JOIN map_relation r
        ON r.subject_id = claim.city_id AND r.type = 'located_in' AND r.valid && claim.valid
      WHERE r.object_id = claim.state_id
      UNION ALL
      SELECT claim.city_id, claim.state_id, claim.state, claim.valid * r.valid * m.valid
      FROM claim JOIN map_relation r
        ON r.subject_id = claim.city_id AND r.type = 'located_in' AND r.valid && claim.valid
      JOIN map_relation m ON m.subject_id = r.object_id AND m.type = 'part_of'
        AND m.object_id = claim.state_id AND m.valid && (claim.valid * r.valid)
    ), relation AS (
      SELECT gen_random_uuid() AS id, city_id, state_id, state, unnest(range_agg(valid)) AS valid
      FROM inside GROUP BY city_id, state_id, state
    ), saved AS (
      INSERT INTO entity_relation (id, subject_id, object_id, type, valid, import_batch_id)
      SELECT id, city_id, state_id, 'capital_of', valid, ${batch} FROM relation RETURNING id
    )
    INSERT INTO citation (source_id, entity_relation_id, locator)
    SELECT ${source}::uuid, id, state FROM saved JOIN relation USING (id)
  `.execute(tx);
}
