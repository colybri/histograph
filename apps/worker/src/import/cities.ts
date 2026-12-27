import { createHash } from 'node:crypto';
import type { Database, Schema } from '@histograph/db';
import { toPostgresRange } from '@histograph/domain';
import { sql, type Transaction } from 'kysely';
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
      SELECT DISTINCT import_batch_id AS id FROM city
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
      INSERT INTO city (entity_id, location, valid, since, prominence, import_batch_id)
      SELECT id, ST_SetSRID(ST_MakePoint(longitude, latitude), 4326), valid, since, prominence, ${batch}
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
      INSERT INTO citation (source_id, city_id, locator)
      SELECT CASE since WHEN 'occupied' THEN ${pleiades}::uuid ELSE ${wikidata}::uuid END, id, evidence
      FROM unnest(
        ${cities.map((c) => id(c.id))}::uuid[],
        ${cities.map((c) => c.since)}::text[],
        ${cities.map((c) => c.evidence)}::text[]
      ) AS c (id, since, evidence)
    `.execute(tx);
    await saveNames(tx, cities, id);
    await locate(tx, batch);
    await correct(tx, batch, corrections, id);
    await sql`ANALYZE entity, entity_name, city, entity_relation, citation`.execute(tx);
    await saveCapitals(tx, batch, wikidata, capitals, id);

    const { rows } = await sql<{ message: string }>`
      SELECT slug || ' is never inside a state' AS message FROM entity e
      WHERE kind = 'city' AND NOT EXISTS (
        SELECT FROM entity_relation WHERE subject_id = e.id AND type = 'located_in'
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
    INSERT INTO entity_name (entity_id, lang, name, valid)
    SELECT entity_id, lang, name, valid FROM named WHERE valid IS NOT NULL
    UNION ALL
    SELECT entity_id, lang, name, unnest('{(,)}'::datemultirange - coalesce((
      SELECT range_agg(valid) FROM named other
      WHERE other.entity_id = named.entity_id AND other.lang = named.lang AND other.valid IS NOT NULL
    ), '{}'))
    FROM named WHERE valid IS NULL
  `.execute(tx);
}

/** The coasts of the main source are smoothed, and leave out many ports by more than its borders. */
export const MAX_DISTANCE_METRES = 20_000;

/**
 * A city belongs to the state whose borders surround it. If there is none, to the nearest one
 * that is not too far.
 */
async function locate(tx: Transaction<Schema>, batch: string): Promise<void> {
  // Whole empires have too many vertices to look for one point in them.
  await sql`
    CREATE TEMP TABLE piece ON COMMIT DROP AS
    SELECT entity_id, valid, ST_Subdivide(geom, 128) AS geom
    FROM map_territory WHERE NOT composed
  `.execute(tx);
  await sql`CREATE INDEX ON piece USING gist (geom)`.execute(tx);
  await sql`ANALYZE piece`.execute(tx);
  await sql`
    CREATE TEMP TABLE located ON COMMIT DROP AS
    SELECT DISTINCT city.entity_id AS city_id, p.entity_id AS state_id,
      datemultirange(p.valid * city.valid) AS valid
    FROM city JOIN piece p ON p.valid && city.valid AND ST_Intersects(p.geom, location)
  `.execute(tx);
  await sql`CREATE INDEX ON located (city_id)`.execute(tx);
  await sql`ANALYZE located`.execute(tx);
  await sql`
    CREATE TEMP TABLE alone ON COMMIT DROP AS
    SELECT city.entity_id AS city_id, location, datemultirange(city.valid) - coalesce((
      SELECT range_agg(period) FROM located, LATERAL unnest(located.valid) AS period
      WHERE city_id = city.entity_id
    ), '{}') AS valid
    FROM city
  `.execute(tx);
  // Without it the database looks at every piece for every city.
  await sql`ANALYZE alone`.execute(tx);
  await sql`
    WITH near AS (
      SELECT city_id, p.entity_id AS state_id, alone.valid * datemultirange(p.valid) AS valid,
        min(ST_Distance(p.geom::geography, location::geography)) AS distance
      FROM alone JOIN piece p ON p.valid && alone.valid
        -- A box in degrees that holds the circle, to use the index.
        AND p.geom && ST_Expand(location, ${MAX_DISTANCE_METRES} / 111000.0 / greatest(cos(radians(ST_Y(location))), 0.1))
      GROUP BY 1, 2, 3
    )
    INSERT INTO located
    SELECT city_id, state_id, valid - coalesce(range_agg(valid) OVER (
      PARTITION BY city_id ORDER BY distance GROUPS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
    ), '{}')
    FROM near WHERE distance <= ${MAX_DISTANCE_METRES}
  `.execute(tx);
  await sql`
    WITH relation AS (
      SELECT gen_random_uuid() AS id, city_id, state_id, unnest(range_agg(period)) AS valid
      FROM located, LATERAL unnest(valid) AS period
      GROUP BY city_id, state_id
    ), saved AS (
      INSERT INTO entity_relation (id, subject_id, object_id, type, valid, attributes, import_batch_id)
      SELECT id, city_id, state_id, 'located_in', valid, '{"derived": true}', ${batch} FROM relation
      RETURNING id
    )
    -- The source of the borders is the one of the relation.
    INSERT INTO citation (source_id, entity_relation_id, locator)
    SELECT DISTINCT c.source_id, r.id, 'Borders of ' || e.slug
    FROM saved JOIN relation r USING (id)
    JOIN entity e ON e.id = r.state_id
    JOIN territory_version t ON t.entity_id = r.state_id AND t.valid && r.valid
    JOIN citation c ON c.territory_version_id = t.id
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
    // What is left of each relation before and after those years keeps its source.
    await sql`
      WITH removed AS (
        DELETE FROM entity_relation
        WHERE subject_id = ${id(city)} AND type = 'located_in' AND valid && ${valid}::daterange
        RETURNING *
      ), cited AS (
        SELECT DISTINCT entity_relation_id, source_id, locator FROM citation
        WHERE entity_relation_id IN (SELECT id FROM removed)
      ), rest AS (
        SELECT gen_random_uuid() AS id, removed.id AS old_id, subject_id, object_id, attributes,
          unnest(datemultirange(valid) - ${valid}::daterange::datemultirange) AS valid
        FROM removed
      ), saved AS (
        INSERT INTO entity_relation (id, subject_id, object_id, type, valid, attributes, import_batch_id)
        SELECT id, subject_id, object_id, 'located_in', valid, attributes, ${batch} FROM rest
      )
      INSERT INTO citation (source_id, entity_relation_id, locator)
      SELECT source_id, rest.id, locator FROM rest JOIN cited ON entity_relation_id = old_id
    `.execute(tx);
    if (state === null) continue;
    const { id: stateId } = await tx
      .selectFrom('entity')
      .select('id')
      .where('slug', '=', state)
      .executeTakeFirstOrThrow(() => new Error(`There is no state "${state}" to correct ${city}`));
    const { id: relation } = await tx
      .insertInto('entity_relation')
      .values({
        ...{ subject_id: id(city), object_id: stateId, type: 'located_in', valid },
        import_batch_id: batch,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    await tx
      .insertInto('citation')
      .values({ source_id: sourceId, entity_relation_id: relation, locator })
      .execute();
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
      FROM claim JOIN entity_relation r
        ON r.subject_id = claim.city_id AND r.type = 'located_in' AND r.valid && claim.valid
      WHERE r.object_id = claim.state_id
      UNION ALL
      SELECT claim.city_id, claim.state_id, claim.state, claim.valid * r.valid * m.valid
      FROM claim JOIN entity_relation r
        ON r.subject_id = claim.city_id AND r.type = 'located_in' AND r.valid && claim.valid
      JOIN entity_relation m ON m.subject_id = r.object_id AND m.type = 'part_of'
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
