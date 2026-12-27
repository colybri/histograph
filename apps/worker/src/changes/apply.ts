import type { Database, Schema } from '@histograph/db';
import { type RawBuilder, sql, type Transaction } from 'kysely';
import { toSlug } from '../import/cliopatria.ts';
import { colour } from '../import/contributions.ts';
import { fillState, gainCities, loseCities } from './city-states.ts';
import { cutRelations, cutTerritories, revertChanges } from './replace.ts';

/** Why a published change cannot reach the map. The panel explains it. */
type Reason = 'no_land' | 'no_entity' | 'no_years';
class CannotApply extends Error {
  readonly reason: Reason;

  constructor(reason: Reason) {
    super(reason);
    this.reason = reason;
  }
}

interface Published {
  id: string;
  kind: 'state' | 'city' | 'relation';
  entityId: string | null;
  nameEs: string | null;
  nameEn: string | null;
  wikidataId: string | null;
  sourceTitle: string;
  sourceUrl: string | null;
  locator: string;
  /** Without the years after the end of the map. */
  valid: string;
}

/**
 * Brings the tables of the map up to date with the published changes. The new ones go on top of
 * the rest. If one has been undone, all of them are taken back and applied again without it.
 */
export async function applyChanges(database: Database): Promise<void> {
  await database.transaction().execute(async (tx) => {
    const { rows } = await sql<{ again: boolean }>`
      SELECT EXISTS (
        SELECT FROM change WHERE applied_at IS NOT NULL AND status <> 'published'
      ) OR EXISTS (
        SELECT FROM change late JOIN change applied ON applied.published_at > late.published_at
        WHERE late.status = 'published' AND late.applied_at IS NULL AND late.problem IS NULL
          AND applied.applied_at IS NOT NULL
      ) AS again
    `.execute(tx);
    if (rows[0]?.again) {
      // The ones that stay give the same borders as before.
      await sql`
        UPDATE map_update SET pending = true, years = years + coalesce((
          SELECT range_agg(valid) FROM change c
          JOIN (
            SELECT change_id, valid FROM change_territory
            UNION ALL SELECT change_id, valid FROM change_relation
          ) AS part ON change_id = c.id
          WHERE applied_at IS NOT NULL AND status <> 'published'
        ), '{}')
      `.execute(tx);
      await revertChanges(tx);
    }

    const pending = await sql<Published>`
      SELECT id, entity_id AS "entityId", new_name_es AS "nameEs", new_name_en AS "nameEn",
        new_wikidata_id AS "wikidataId", source_title AS "sourceTitle",
        source_url AS "sourceUrl", locator,
        CASE WHEN t.change_id IS NOT NULL THEN 'state'
          WHEN y.change_id IS NOT NULL THEN 'city' ELSE 'relation' END AS kind,
        (coalesce(t.valid, y.valid, r.valid) * daterange(NULL, (
          SELECT max(upper(valid)) FROM territory_version WHERE change_id IS NULL
        )))::text AS valid
      FROM change c
      LEFT JOIN change_territory t ON t.change_id = c.id
      LEFT JOIN change_city y ON y.change_id = c.id
      LEFT JOIN change_relation r ON r.change_id = c.id
      WHERE status = 'published' AND applied_at IS NULL AND problem IS NULL
      ORDER BY published_at, id
    `.execute(tx);
    for (const change of pending.rows) {
      // One that fails does not hold back the rest.
      await sql`SAVEPOINT change`.execute(tx);
      try {
        await apply(tx, change);
        await sql`UPDATE change SET applied_at = now() WHERE id = ${change.id}`.execute(tx);
      } catch (error) {
        await sql`ROLLBACK TO SAVEPOINT change`.execute(tx);
        const reason = error instanceof CannotApply ? error.reason : 'failed';
        if (reason === 'failed') console.error(`Change ${change.id} cannot be applied`, error);
        await sql`UPDATE change SET problem = ${reason} WHERE id = ${change.id}`.execute(tx);
      }
    }
  });
}

async function apply(tx: Transaction<Schema>, change: Published): Promise<void> {
  if (change.valid === 'empty') throw new CannotApply('no_years');
  const entity = change.entityId ?? (await addEntity(tx, change));
  await requireEntity(tx, entity);
  await tx
    .insertInto('source')
    .values({
      ...{ id: change.id, code: `change-${change.id}`, change_id: change.id },
      ...{ title: change.sourceTitle, url: change.sourceUrl ?? '' },
      ...{ version: '', license: '', attribution: '' },
    })
    .execute();
  const drawn = await { state: applyBorders, city: applyCity, relation: applyRelation }[
    change.kind
  ](tx, change, entity);
  await sql`
    UPDATE map_update SET pending = true,
      years = CASE WHEN ${drawn} THEN years + ${change.valid}::daterange::datemultirange ELSE years END
  `.execute(tx);
}

async function requireEntity(tx: Transaction<Schema>, id: string): Promise<void> {
  const { rows } = await sql`SELECT FROM entity WHERE id = ${id}`.execute(tx);
  if (!rows.length) throw new CannotApply('no_entity');
}

/** A state or a city that is not on the map. Its id is the one of the change that adds it. */
async function addEntity(tx: Transaction<Schema>, change: Published): Promise<string> {
  const { id, kind, nameEs, nameEn, wikidataId } = change;
  if (nameEs === null || nameEn === null) throw new CannotApply('no_entity');
  const base = [toSlug(nameEn) || id.slice(0, 8), ...(kind === 'city' ? ['city'] : [])].join('-');
  const taken = await tx.selectFrom('entity').select('id').where('slug', '=', base).execute();
  await tx
    .insertInto('entity')
    .values({
      ...{ id, change_id: id, wikidata_id: wikidataId, status: 'published' },
      kind: kind === 'city' ? 'city' : 'polity',
      slug: taken.length ? `${base}-${id.slice(0, 8)}` : base,
    })
    .execute();
  await tx
    .insertInto('entity_name')
    .values([
      { entity_id: id, lang: 'es', name: nameEs },
      { entity_id: id, lang: 'en', name: nameEn },
    ])
    .execute();
  return id;
}

/** Whether the map draws something else in those years: each kind of change says so. */
async function applyBorders(
  tx: Transaction<Schema>,
  { id, valid, locator }: Published,
  state: string,
): Promise<boolean> {
  await sql`DROP TABLE IF EXISTS pg_temp.old_border`.execute(tx);
  await sql`
    CREATE TEMP TABLE old_border AS
    SELECT geom, valid * ${valid}::daterange AS valid FROM map_territory
    WHERE entity_id = ${state} AND valid && ${valid}::daterange
  `.execute(tx);
  await cutTerritories(tx, id, state, valid);
  const { rows } = await sql<{ id: string }>`
    WITH land AS (
      SELECT ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_Difference(c.geom, coalesce(
        (SELECT ST_Union(s.geom) FROM sea s WHERE ST_Intersects(s.geom, c.geom)),
        'SRID=4326;POLYGON EMPTY'::geometry
      ))), 3)) AS geom, border_precision
      FROM change_territory c WHERE change_id = ${id}
    )
    INSERT INTO territory_version (entity_id, valid, geom, border_precision, status, change_id)
    SELECT ${state}, ${valid}::daterange, geom, border_precision, 'published', ${id}
    FROM land WHERE NOT ST_IsEmpty(geom) AND ST_Area(geom::geography) > 1e5
    RETURNING id
  `.execute(tx);
  const territory = rows[0]?.id;
  if (!territory) throw new CannotApply('no_land');
  await cite(tx, id, sql`territory_version_id`, territory, locator);
  // Only a new state needs a colour. The others keep theirs.
  if (state === id) await colour(tx, state);
  await loseCities(tx, id, state, territory);
  await gainCities(tx, id, state, territory);
  return true;
}

async function applyCity(
  tx: Transaction<Schema>,
  { id, valid, locator }: Published,
  city: string,
): Promise<boolean> {
  if (city === id) {
    // Nobody has counted in how many languages Wikipedia has it, so it goes with the average ones.
    await sql`
      INSERT INTO city (entity_id, location, valid, since, prominence)
      SELECT ${city}, location, ${valid}::daterange, since, coalesce((
        SELECT percentile_disc(0.5) WITHIN GROUP (ORDER BY prominence) FROM city
      ), 0)
      FROM change_city WHERE change_id = ${id}
    `.execute(tx);
    await fillState(tx, id, city, sql`${valid}::daterange::datemultirange`);
  } else {
    await sql`
      INSERT INTO replaced_city (entity_id, location, valid, since, citations)
      SELECT entity_id, location, valid, since, (
        SELECT coalesce(jsonb_agg(jsonb_build_object('source_id', source_id, 'locator', locator)), '[]')
        FROM citation WHERE city_id = entity_id
      )
      FROM city WHERE entity_id = ${city}
      ON CONFLICT (entity_id) DO NOTHING
    `.execute(tx);
    const { rows } = await sql<{ moved: boolean; before: string }>`
      SELECT NOT ST_Equals(old.location, new.location) AS moved, old.valid::text AS before
      FROM city old, change_city new WHERE entity_id = ${city} AND change_id = ${id}
    `.execute(tx);
    const [found] = rows;
    if (!found) throw new CannotApply('no_entity');
    await sql`
      UPDATE city SET location = new.location, valid = ${valid}::daterange, since = new.since
      FROM change_city new WHERE entity_id = ${city} AND change_id = ${id}
    `.execute(tx);
    await sql`DELETE FROM citation WHERE city_id = ${city}`.execute(tx);
    // It cannot be the capital of a state, nor inside one, when it did not exist.
    await cutRelations(
      tx,
      id,
      sql`SELECT id, datemultirange(valid) - ${valid}::daterange::datemultirange AS years
        FROM entity_relation WHERE subject_id = ${city} AND NOT valid <@ ${valid}::daterange`,
    );
    if (found.moved) {
      await cutRelations(
        tx,
        id,
        sql`SELECT id, datemultirange(valid) AS years FROM entity_relation
          WHERE subject_id = ${city} AND type = 'located_in' AND attributes ? 'derived'`,
      );
    }
    const years = found.moved
      ? sql`${valid}::daterange::datemultirange`
      : sql`(${valid}::daterange::datemultirange - ${found.before}::daterange::datemultirange)`;
    await fillState(tx, id, city, years);
  }
  await cite(tx, id, sql`city_id`, city, locator);
  return false;
}

async function applyRelation(
  tx: Transaction<Schema>,
  { id, valid, locator }: Published,
  subject: string,
): Promise<boolean> {
  const {
    type,
    object_id: object,
    holds,
    both_ways: symmetric,
  } = await tx
    .selectFrom('change_relation')
    .innerJoin('relation_type', 'code', 'type')
    .select(['type', 'object_id', 'holds', 'both_ways'])
    .where('change_id', '=', id)
    .executeTakeFirstOrThrow();
  await requireEntity(tx, object);
  // A city is in one state each year. An alliance is the same from both sides.
  const replaced =
    holds && type === 'located_in'
      ? sql`subject_id = ${subject}`
      : symmetric
        ? sql`((subject_id = ${subject} AND object_id = ${object})
            OR (subject_id = ${object} AND object_id = ${subject}))`
        : sql`subject_id = ${subject} AND object_id = ${object}`;
  await cutRelations(
    tx,
    id,
    sql`SELECT id, datemultirange(valid * ${valid}::daterange) AS years FROM entity_relation
      WHERE type = ${type} AND valid && ${valid}::daterange AND ${replaced}`,
  );
  if (holds) {
    const { id: relation } = await tx
      .insertInto('entity_relation')
      .values({ subject_id: subject, object_id: object, type, valid, change_id: id })
      .returning('id')
      .executeTakeFirstOrThrow();
    await cite(tx, id, sql`entity_relation_id`, relation, locator);
  }
  // The members of an empire have its colour.
  return type === 'part_of';
}

const cite = (
  tx: Transaction<Schema>,
  source: string,
  column: RawBuilder<unknown>,
  id: string,
  locator: string,
) =>
  sql`INSERT INTO citation (source_id, ${column}, locator) VALUES (${source}, ${id}, ${locator})`.execute(
    tx,
  );
