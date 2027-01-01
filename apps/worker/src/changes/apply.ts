import type { Database, Schema } from '@histograph/db';
import { type RawBuilder, sql, type Transaction } from 'kysely';
import { toSlug } from '../import/cliopatria.ts';
import { colour } from '../import/contributions.ts';
import { affect, findAffected, HOLDING, locateCities, trackCities } from './city-states.ts';
import {
  stackColours,
  stackDescriptions,
  stackGeneralNames,
  stackKinds,
  stackNames,
  stackRelations,
  stackTerritories,
  stackWhole,
} from './layers.ts';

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
  kind:
    | 'state'
    | 'city'
    | 'relation'
    | 'name'
    | 'colour'
    | 'dispute'
    | 'placeName'
    | 'route'
    | 'resource'
    | 'event'
    | 'war'
    | 'campaign'
    | 'stages'
    | 'kind'
    | 'description'
    | 'merge';
  entityId: string | null;
  nameEs: string | null;
  nameEn: string | null;
  wikidataId: string | null;
  newRegion: boolean;
  newSite: boolean;
  newCulture: boolean;
  newDescription: string | null;
  sourceTitle: string;
  sourceUrl: string | null;
  locator: string;
  /** Only a relation has these three. */
  type: string | null;
  objectId: string | null;
  holds: boolean | null;
  /** Only a merge has it: the one that stays. */
  intoId: string | null;
  /** Without the years after the end of the map. '' for what has none, such as a colour or a merge. */
  valid: string;
}

/** With more than these, locating all the cities is faster than looking for the affected ones. */
const MANY_CHANGES = 50;

/**
 * Brings the tables of the map up to date: takes away the changes that have been undone, and puts
 * the new ones on top of the rest. The ones that stay are not touched.
 */
export async function applyChanges(database: Database): Promise<void> {
  await database.transaction().execute(async (tx) => {
    const { rows } = await sql<{ total: number }>`
      SELECT count(*)::int AS total FROM change
      WHERE (status = 'published') <> (applied_at IS NOT NULL) AND problem IS NULL
    `.execute(tx);
    await trackCities(tx, (rows[0]?.total ?? 0) > MANY_CHANGES);
    // From the last one, because they can refer to what an earlier one added.
    const undone = await read(
      tx,
      sql`status <> 'published' AND applied_at IS NOT NULL ORDER BY published_at DESC, id DESC`,
    );
    for (const change of undone) {
      await takeAway(tx, change);
      await sql`UPDATE change SET applied_at = NULL WHERE id = ${change.id}`.execute(tx);
    }

    const waiting = sql`status = 'published' AND applied_at IS NULL AND problem IS NULL
      ORDER BY published_at, id LIMIT 1`;
    // One by one, because the one that adds an entity can wake up others that were waiting for it.
    for (;;) {
      const [change] = await read(tx, waiting);
      if (!change) break;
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

    await locateCities(tx);
    // After the cities, because some of them cited what is no longer on the map.
    if (undone.length) await forgetSources(tx);
  });
}

/** Where each kind of change keeps what it says, and which of them have years. */
const CHANGE_TABLES: { kind: Published['kind']; table: string; dated?: boolean }[] = [
  { kind: 'state', table: 'change_territory', dated: true },
  { kind: 'city', table: 'change_city', dated: true },
  { kind: 'relation', table: 'change_relation', dated: true },
  { kind: 'name', table: 'change_name', dated: true },
  { kind: 'colour', table: 'change_colour' },
  { kind: 'kind', table: 'change_kind' },
  { kind: 'description', table: 'change_description' },
  { kind: 'merge', table: 'change_merge' },
  { kind: 'dispute', table: 'change_dispute', dated: true },
  { kind: 'placeName', table: 'change_place_name', dated: true },
  { kind: 'route', table: 'change_route', dated: true },
  { kind: 'resource', table: 'change_resource' },
  { kind: 'event', table: 'change_dated_event', dated: true },
  { kind: 'war', table: 'change_war', dated: true },
  { kind: 'campaign', table: 'change_campaign', dated: true },
  { kind: 'stages', table: 'change_stages', dated: true },
];

/**
 * The changes that `which` selects, in its order. Each one is only in one of the tables, and they
 * are looked up one by one: joining them all takes PostgreSQL longer to plan than to run.
 */
async function read(tx: Transaction<Schema>, which: RawBuilder<unknown>): Promise<Published[]> {
  const tables = CHANGE_TABLES.map(
    ({ kind, table, dated }) => sql`
      SELECT ${sql.lit(kind)} AS kind, ${dated ? sql`valid` : sql`NULL::daterange`} AS valid
      FROM ${sql.table(table)} WHERE change_id = c.id`,
  );
  const { rows } = await sql<Published>`
    SELECT c.id, entity_id AS "entityId", new_name_es AS "nameEs", new_name_en AS "nameEn",
      new_wikidata_id AS "wikidataId", new_region AS "newRegion",
      new_site AS "newSite", new_culture AS "newCulture", new_description AS "newDescription", source_title AS "sourceTitle",
      source_url AS "sourceUrl", locator, r.type, r.object_id AS "objectId", r.holds,
      m.into_id AS "intoId", coalesce(k.kind, 'relation') AS kind,
      coalesce((k.valid * daterange(NULL, (
        SELECT max(upper(valid)) FROM territory_version WHERE change_id IS NULL
      )))::text, '') AS valid
    FROM (
      SELECT *, row_number() OVER () AS place FROM (SELECT * FROM change WHERE ${which}) AS chosen
    ) AS c
    LEFT JOIN LATERAL (${sql.join(tables, sql` UNION ALL `)}) AS k ON true
    LEFT JOIN change_relation r ON r.change_id = c.id
    LEFT JOIN change_merge m ON m.change_id = c.id
    ORDER BY place
  `.execute(tx);
  return rows;
}

async function apply(tx: Transaction<Schema>, change: Published): Promise<void> {
  if (change.valid === 'empty') throw new CannotApply('no_years');
  const { kind, id } = change;
  // These are not an entity: their versions are all that there is of them.
  const isEntity = ![
    ...['dispute', 'placeName', 'route', 'resource', 'event', 'war', 'campaign'],
  ].includes(kind);
  const entity = change.entityId ?? (isEntity ? await addEntity(tx, change) : id);
  if (isEntity) await requireEntity(tx, entity);
  await tx
    .insertInto('source')
    .values({
      ...{ id: change.id, code: `change-${change.id}`, change_id: change.id },
      ...{ title: change.sourceTitle, url: change.sourceUrl ?? '' },
      ...{ version: '', license: '', attribution: '' },
    })
    // It is still there if a later change kept something of this one after it was undone.
    .onConflict((conflict) =>
      conflict.column('id').doUpdateSet({ title: change.sourceTitle, url: change.sourceUrl ?? '' }),
    )
    .execute();
  const { rows } = await sql<{ layer: string }>`
    SELECT nextval('change_layer')::text AS layer
  `.execute(tx);
  const layer = rows[0]?.layer ?? '';
  const how = {
    ...{ state: applyBorders, city: applyCity, relation: applyRelation },
    ...{ name: applyName, colour: applyColour, dispute: applyDispute },
    ...{ stages: applyStages, kind: applyKind, merge: applyMerge },
    description: applyDescription,
    ...{ placeName: applyPlaceName, route: applyRoute, event: applyEvent },
    resource: applyResource,
    ...{ war: applyWar, campaign: applyCampaign },
  };
  if (change.newDescription !== null) {
    await describe(tx, change, entity, layer, sql`${change.newDescription}`);
  }
  // While it is still on the map, to know its years.
  if (kind === 'merge') await redraw(tx, change, entity);
  await how[change.kind](tx, change, entity, layer);
  await redraw(tx, change, entity);
}

/** Everything that a change can have added to the map. The entities go last. */
const TABLES = [
  ...(['territory_version', 'entity_relation', 'city_version'] as const),
  ...([
    'dispute_version',
    'place_name_version',
    'route_version',
    'resource_version',
    'event_version',
    'war_version',
    'campaign_version',
    'stage_version',
  ] as const),
  ...([
    'name_version',
    'general_name_version',
    'colour_version',
    'kind_version',
    'description_version',
    'entity',
  ] as const),
] as const;

/** The versions that the change covered show again, except where a later one covers them. */
async function takeAway(tx: Transaction<Schema>, change: Published): Promise<void> {
  const { id, kind, valid } = change;
  const entity = change.entityId ?? id;
  if (kind === 'state') await findAffected(tx, entity, valid);
  if (kind === 'name') await redraw(tx, change, entity);
  for (const table of TABLES) {
    await tx.deleteFrom(table).where('change_id', '=', id).execute();
  }
  if (kind === 'state') {
    await stackTerritories(tx, entity);
  } else if (kind === 'city') {
    await stackWhole(tx, 'city_version', entity);
    await affect(tx, entity);
  } else if (kind === 'name') {
    await stackNames(tx, entity);
    await stackGeneralNames(tx, entity);
  } else if (kind === 'colour') {
    await stackColours(tx, entity);
  } else if (kind === 'kind') {
    await settleKind(tx, entity);
  } else if (kind === 'description') {
    await stackDescriptions(tx, entity);
  } else if (kind === 'merge') {
    await separate(tx, change, entity);
  } else if (kind === 'stages') {
    await stackWhole(tx, 'stage_version', entity);
  } else if (kind === 'dispute') {
    await stackWhole(tx, 'dispute_version', entity);
  } else if (kind === 'placeName') {
    await stackWhole(tx, 'place_name_version', entity);
  } else if (kind === 'route') {
    await stackWhole(tx, 'route_version', entity);
  } else if (kind === 'resource') {
    await stackWhole(tx, 'resource_version', entity);
  } else if (kind === 'event') {
    await stackWhole(tx, 'event_version', entity);
  } else if (kind === 'war') {
    await stackWhole(tx, 'war_version', entity);
  } else if (kind === 'campaign') {
    await stackWhole(tx, 'campaign_version', entity);
  } else {
    await settleRelation(tx, change, entity);
  }
  await redraw(tx, change, entity);
}

/**
 * The sources of the changes that are no longer on the map. A later change can keep a stage that
 * one of them added, and then its source stays with it.
 */
async function forgetSources(tx: Transaction<Schema>): Promise<void> {
  await sql`
    DELETE FROM source s USING change c
    WHERE c.id = s.change_id AND c.status <> 'published'
      AND NOT EXISTS (SELECT FROM citation WHERE source_id = s.id)
      AND NOT EXISTS (SELECT FROM stage WHERE source_id = s.id)
  `.execute(tx);
}

/** Which years of the map have to be drawn again. */
async function redraw(
  tx: Transaction<Schema>,
  { id, kind, type, valid }: Published,
  entity: string,
): Promise<void> {
  // The cards ask the API for them, so the files of the map stay as they are.
  if (kind === 'resource') return;
  // The map draws the borders, and gives the members of an empire and the regions its colour.
  const drawn =
    kind === 'state' || (type !== null && HOLDING.includes(type))
      ? sql`${valid}::daterange::datemultirange`
      : null;
  const life = sql`(
    SELECT range_agg(valid) FROM map_territory
    WHERE entity_id = ${entity} OR (${kind === 'colour'} AND ${entity} IN (realm_id, painted_as))
  )`;
  // The same without the view, which takes a while when many come together. What takes its colour
  // from this one only does while it has a link with it.
  const drawnOrLinked = sql`(
    SELECT range_agg(period) FROM (
      SELECT unnest(shown) AS period FROM territory_version
      WHERE entity_id = ${entity} AND hypothesis = 'main' AND status = 'published'
      UNION ALL
      SELECT unnest(r.shown * t.shown) FROM entity_relation r
      JOIN territory_version t ON t.entity_id = r.subject_id
        AND t.hypothesis = 'main' AND t.status = 'published' AND t.shown && r.shown
      WHERE r.object_id = ${entity} AND r.type IN (${sql.join(HOLDING)})
    ) AS periods
  )`;
  const years =
    kind === 'kind' || kind === 'merge'
      ? drawnOrLinked
      : kind === 'colour'
        ? life
        : kind === 'name'
          ? sql`${life} * (SELECT range_agg(valid) FROM name_version WHERE change_id = ${id})`
          : drawn;
  await sql`
    UPDATE map_update SET pending = true, years = years + coalesce(${years}, '{}'::datemultirange)
  `.execute(tx);
}

async function requireEntity(tx: Transaction<Schema>, id: string): Promise<void> {
  const { rows } = await sql`
    SELECT FROM entity WHERE id = ${id} AND status = 'published'
  `.execute(tx);
  if (!rows.length) throw new CannotApply('no_entity');
}

/** A state, a region, a city or a site that is not on the map. Its id is the one of the change that adds it. */
async function addEntity(tx: Transaction<Schema>, change: Published): Promise<string> {
  const { id, kind, nameEs, nameEn, wikidataId, newRegion, newSite, newCulture } = change;
  if (nameEs === null || nameEn === null) throw new CannotApply('no_entity');
  const place = kind === 'city' ? (newSite ? 'site' : 'city') : null;
  const base = [toSlug(nameEn) || id.slice(0, 8), ...(place ? [place] : [])].join('-');
  const taken = await tx.selectFrom('entity').select('id').where('slug', '=', base).execute();
  await tx
    .insertInto('entity')
    .values({
      ...{ id, change_id: id, wikidata_id: wikidataId, status: 'published' },
      kind: place ?? (newRegion ? 'region' : 'polity'),
      is_culture: newCulture,
      slug: taken.length ? `${base}-${id.slice(0, 8)}` : base,
    })
    .execute();
  await tx
    .insertInto('name_version')
    .values([
      { entity_id: id, lang: 'es', name: nameEs },
      { entity_id: id, lang: 'en', name: nameEn },
    ])
    .execute();
  await wakeUp(tx, id);
  return id;
}

/** The ones that could not be applied because what this change adds was missing. */
async function wakeUp(tx: Transaction<Schema>, id: string): Promise<void> {
  await sql`
    UPDATE change SET problem = NULL
    WHERE problem = 'no_entity' AND (entity_id = ${id} OR id IN (
      SELECT change_id FROM change_relation WHERE object_id = ${id}
      UNION ALL
      SELECT change_id FROM change_place_name WHERE ${id} IN (used_by_id, refers_to_id)
      UNION ALL
      SELECT change_id FROM change_route_state WHERE entity_id = ${id}
      UNION ALL
      SELECT change_id FROM change_route_stop WHERE entity_id = ${id}
      UNION ALL
      SELECT change_id FROM change_resource_entity WHERE entity_id = ${id}
    ))
  `.execute(tx);
}

async function applyBorders(
  tx: Transaction<Schema>,
  { id, valid, locator }: Published,
  state: string,
  layer: string,
): Promise<void> {
  const { rows } = await sql<{ id: string }>`
    WITH land AS (
      SELECT ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_Difference(c.geom, coalesce(
        (SELECT ST_Union(s.geom) FROM sea s WHERE ST_Intersects(s.geom, c.geom)),
        'SRID=4326;POLYGON EMPTY'::geometry
      ))), 3)) AS geom, border_precision, c.composed AND EXISTS (
        SELECT FROM territory_version t
        WHERE t.entity_id = ${state} AND t.composed AND t.valid && c.valid
      ) AS composed
      FROM change_territory c WHERE change_id = ${id}
    )
    INSERT INTO territory_version
      (entity_id, valid, geom, border_precision, composed, status, change_id, layer, shown)
    SELECT ${state}, ${valid}::daterange, geom, border_precision, composed, 'published', ${id},
      ${layer}, '{}'
    FROM land WHERE NOT ST_IsEmpty(geom) AND ST_Area(geom::geography) > 1e5
    RETURNING id
  `.execute(tx);
  const territory = rows[0]?.id;
  if (!territory) throw new CannotApply('no_land');
  await cite(tx, id, sql`territory_version_id`, territory, locator);
  await stackTerritories(tx, state);
  // Only a new state needs a colour. The others keep theirs.
  if (state === id) await colour(tx, state);
  await findAffected(tx, state, valid);
}

async function applyCity(
  tx: Transaction<Schema>,
  { id, valid, locator }: Published,
  city: string,
  layer: string,
): Promise<void> {
  // Nobody has counted in how many languages Wikipedia has a new one, so it goes with the average.
  await sql`
    INSERT INTO city_version
      (id, entity_id, location, valid, since, prominence, change_id, layer, current)
    SELECT ${id}, ${city}, location, ${valid}::daterange, since, coalesce(
      (SELECT prominence FROM city WHERE entity_id = ${city}),
      (SELECT percentile_disc(0.5) WITHIN GROUP (ORDER BY prominence) FROM city),
      0
    ), ${id}, ${layer}, false
    FROM change_city WHERE change_id = ${id}
  `.execute(tx);
  await cite(tx, id, sql`city_version_id`, id, locator);
  await stackWhole(tx, 'city_version', city);
  await affect(tx, city);
}

/**
 * A name that reaches one end of the life of what it names has no limit there. So it is still the
 * one that shows afterwards, and it also covers the years that someone adds later.
 */
async function applyName(
  tx: Transaction<Schema>,
  { id, valid }: Published,
  entity: string,
  layer: string,
): Promise<void> {
  await sql`
    INSERT INTO general_name_version (entity_id, layer, name_es, name_en, change_id)
    SELECT ${entity}, ${layer}, name_es, name_en, ${id}
    FROM change_name WHERE change_id = ${id} AND is_general
  `.execute(tx);
  await stackGeneralNames(tx, entity);
  await sql`
    INSERT INTO name_version (entity_id, lang, name, valid, change_id, layer, shown)
    SELECT ${entity}, lang, name, daterange(
      CASE WHEN lower(own) > lower(life) THEN lower(own) END,
      CASE WHEN upper(own) < upper(life) THEN upper(own) END
    ), ${id}, ${layer}, '{}'
    FROM change_name,
      LATERAL (VALUES ('es', name_es), ('en', name_en)) AS named (lang, name),
      LATERAL (SELECT ${valid}::daterange AS own) AS years,
      LATERAL (
        SELECT range_merge(range_agg(period)) AS life FROM (
          SELECT valid AS period FROM map_territory WHERE entity_id = ${entity}
          UNION ALL SELECT valid FROM city WHERE entity_id = ${entity}
          -- A name for several states lives as long as they are in it.
          UNION ALL SELECT valid FROM map_relation
            WHERE object_id = ${entity} AND type = 'belongs_to_group'
        ) AS periods
      ) AS lived
    WHERE change_id = ${id} AND name IS NOT NULL AND NOT is_general
  `.execute(tx);
  await stackNames(tx, entity);
}

/** Its last version replaces the others whole, with the parties. */
async function applyDispute(
  tx: Transaction<Schema>,
  { id, nameEn, valid, locator }: Published,
  dispute: string,
  layer: string,
): Promise<void> {
  const before = await tx
    .selectFrom('dispute_version')
    .select('slug')
    .where('dispute_id', '=', dispute)
    .where('current', '=', true)
    .executeTakeFirst();
  if (!before && dispute !== id) throw new CannotApply('no_entity');
  const base = toSlug(nameEn ?? '') || id.slice(0, 8);
  const taken = await tx
    .selectFrom('dispute_version')
    .select('id')
    .where('slug', '=', base)
    .execute();
  const slug = before?.slug ?? (taken.length ? `${base}-${id.slice(0, 8)}` : base);
  // The sea is too coarse for some islands in dispute, so it only takes from the land that is new.
  const { rows } = await sql`
    WITH before AS (
      SELECT coalesce((
        SELECT geom FROM dispute_version WHERE dispute_id = ${dispute} AND current
      ), 'SRID=4326;POLYGON EMPTY'::geometry) AS geom
    ), land AS (
      SELECT c.*, ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_Union(
        ST_Intersection(c.geom, before.geom),
        ST_Difference(ST_Difference(c.geom, before.geom), coalesce(
          (SELECT ST_Union(s.geom) FROM sea s WHERE ST_Intersects(s.geom, c.geom)),
          'SRID=4326;POLYGON EMPTY'::geometry
        ))
      )), 3)) AS shape
      FROM change_dispute c, before WHERE change_id = ${id}
    )
    INSERT INTO dispute_version
      (id, dispute_id, slug, name_es, name_en, valid, geom, holds, change_id, layer, current)
    SELECT ${id}, ${dispute}, ${slug}, name_es, name_en, ${valid}::daterange, shape, holds,
      ${id}, ${layer}, false
    FROM land WHERE NOT ST_IsEmpty(shape)
    RETURNING id
  `.execute(tx);
  if (!rows.length) throw new CannotApply('no_land');
  await sql`
    INSERT INTO dispute_party (version_id, role, position, name, entity_id, valid)
    SELECT change_id, role, position, name, (SELECT id FROM entity WHERE id = p.entity_id),
      coalesce(valid, ${valid}::daterange) * ${valid}::daterange
    FROM change_dispute_party p
    WHERE change_id = ${id} AND NOT isempty(coalesce(valid, ${valid}::daterange) * ${valid}::daterange)
  `.execute(tx);
  await cite(tx, id, sql`dispute_version_id`, id, locator);
  await stackWhole(tx, 'dispute_version', dispute);
  if (dispute === id) await wakeUp(tx, id);
}

/** Its last version replaces the others whole, like the one of a dispute. */
async function applyPlaceName(
  tx: Transaction<Schema>,
  { id, nameEs, nameEn, valid, locator }: Published,
  placeName: string,
  layer: string,
): Promise<void> {
  const before = await tx
    .selectFrom('place_name_version')
    .select('slug')
    .where('place_name_id', '=', placeName)
    .where('current', '=', true)
    .executeTakeFirst();
  if (!before && placeName !== id) throw new CannotApply('no_entity');
  const proposed = await tx
    .selectFrom('change_place_name')
    .selectAll()
    .where('change_id', '=', id)
    .executeTakeFirstOrThrow();
  await requireEntity(tx, proposed.used_by_id);
  if (proposed.refers_to_id) await requireEntity(tx, proposed.refers_to_id);
  const base = toSlug(nameEn ?? nameEs ?? '') || id.slice(0, 8);
  // Several can be called the same, such as the Iberia of Spain and the one of the Caucasus.
  const taken = await tx
    .selectFrom('place_name_version')
    .select('id')
    .where('slug', '=', base)
    .execute();
  const { change_id, ...row } = proposed;
  await tx
    .insertInto('place_name_version')
    .values({
      ...{ ...row, id, place_name_id: placeName, valid, change_id, layer, current: false },
      slug: before?.slug ?? (taken.length ? `${base}-${id.slice(0, 8)}` : base),
    })
    .execute();
  await cite(tx, id, sql`place_name_version_id`, id, locator);
  await stackWhole(tx, 'place_name_version', placeName);
  if (placeName === id) await wakeUp(tx, id);
}

/** Its last version replaces the others whole, with its cards. */
async function applyResource(
  tx: Transaction<Schema>,
  { id }: Published,
  resource: string,
  layer: string,
): Promise<void> {
  const before = await tx
    .selectFrom('resource_version')
    .select('slug')
    .where('resource_id', '=', resource)
    .where('current', '=', true)
    .executeTakeFirst();
  if (!before && resource !== id) throw new CannotApply('no_entity');
  const cards = await tx
    .selectFrom('change_resource_entity')
    .select(['position', 'entity_id'])
    .where('change_id', '=', id)
    .execute();
  for (const { entity_id } of cards) await requireEntity(tx, entity_id);
  const { change_id, valid, ...proposed } = await tx
    .selectFrom('change_resource')
    .selectAll()
    .where('change_id', '=', id)
    .executeTakeFirstOrThrow();
  const base = toSlug(proposed.title) || id.slice(0, 8);
  // Several can have the same title.
  const taken = await tx
    .selectFrom('resource_version')
    .select('id')
    .where('slug', '=', base)
    .execute();
  await tx
    .insertInto('resource_version')
    .values({
      ...{ ...proposed, id, resource_id: resource, change_id, layer, current: false },
      slug: before?.slug ?? (taken.length ? `${base}-${id.slice(0, 8)}` : base),
    })
    .execute();
  await tx
    .insertInto('resource_entity')
    .values(cards.map((card) => ({ version_id: id, ...card })))
    .execute();
  await stackWhole(tx, 'resource_version', resource);
  if (resource === id) await wakeUp(tx, id);
}

/** Its last version replaces the others whole, with the legs, who took part and the stops. */
async function applyRoute(
  tx: Transaction<Schema>,
  { id, nameEs, nameEn, valid, locator }: Published,
  route: string,
  layer: string,
): Promise<void> {
  const before = await tx
    .selectFrom('route_version')
    .select('slug')
    .where('route_id', '=', route)
    .where('current', '=', true)
    .executeTakeFirst();
  if (!before && route !== id) throw new CannotApply('no_entity');
  for (const table of ['change_route_state', 'change_route_stop'] as const) {
    const linked = await tx
      .selectFrom(table)
      .select('entity_id')
      .where('change_id', '=', id)
      .execute();
    for (const { entity_id } of linked) if (entity_id) await requireEntity(tx, entity_id);
  }
  const base = toSlug(nameEn ?? nameEs ?? '') || id.slice(0, 8);
  const taken = await tx
    .selectFrom('route_version')
    .select('id')
    .where('slug', '=', base)
    .execute();
  const slug = before?.slug ?? (taken.length ? `${base}-${id.slice(0, 8)}` : base);
  await sql`
    INSERT INTO route_version
      (id, route_id, slug, kind, subtype, other_kinds, name_es, name_en, description, resource,
        journey, calendar, parent_id, war_id, causes, valid, holds, change_id, layer, current)
    SELECT change_id, ${route}, ${slug}, kind, subtype, other_kinds, name_es, name_en, description,
      resource, journey, calendar, parent_id, war_id, causes,
      ${valid}::daterange, holds, change_id, ${layer}, false
    FROM change_route WHERE change_id = ${id}
  `.execute(tx);
  // The years end with the map, so a leg can be left without any.
  const years = sql`coalesce(valid, ${valid}::daterange) * ${valid}::daterange`;
  await sql`
    INSERT INTO route_leg
      (version_id, position, geom, valid, medium, certainty, direction, importance,
        branch, stage, departed, arrived, source_title, source_url, locator)
    SELECT change_id, position, geom, ${years}, medium, certainty, direction, importance,
      branch, stage, departed, arrived, source_title, source_url, locator
    FROM change_route_leg
    WHERE change_id = ${id} AND NOT isempty(${years})
  `.execute(tx);
  await sql`
    INSERT INTO route_state (version_id, position, entity_id, name, role, valid)
    SELECT change_id, position, entity_id, name, role, ${years} FROM change_route_state
    WHERE change_id = ${id} AND NOT isempty(${years})
  `.execute(tx);
  await sql`
    INSERT INTO route_stop (version_id, position, role, entity_id, name, location, dated)
    SELECT change_id, position, role, entity_id, name, location, dated
    FROM change_route_stop WHERE change_id = ${id}
  `.execute(tx);
  await sql`
    INSERT INTO route_good (version_id, position, name, direction, leg)
    SELECT change_id, position, name, direction, leg FROM change_route_good WHERE change_id = ${id}
    -- The programs of before the goods only write this one.
    UNION ALL SELECT change_id, 0, resource, 'none', NULL FROM change_route
    WHERE change_id = ${id} AND resource <> ''
      AND NOT EXISTS (SELECT FROM change_route_good WHERE change_id = ${id})
  `.execute(tx);
  await sql`
    INSERT INTO route_figure
      (version_id, position, quantity, unit, valid, source_title, source_url, locator)
    SELECT change_id, position, quantity, unit, ${years}, source_title, source_url, locator
    FROM change_route_figure WHERE change_id = ${id} AND NOT isempty(${years})
  `.execute(tx);
  await cite(tx, id, sql`route_version_id`, id, locator);
  await stackWhole(tx, 'route_version', route);
  if (route === id) await wakeUp(tx, id);
}

/** Its last version replaces the others whole, with the parties. Its days are not cut. */
async function applyEvent(
  tx: Transaction<Schema>,
  { id, nameEs, nameEn, locator }: Published,
  event: string,
  layer: string,
): Promise<void> {
  const before = await tx
    .selectFrom('event_version')
    .select('slug')
    .where('event_id', '=', event)
    .where('current', '=', true)
    .executeTakeFirst();
  if (!before && event !== id) throw new CannotApply('no_entity');
  const base = toSlug(nameEn ?? nameEs ?? '') || id.slice(0, 8);
  const taken = await tx
    .selectFrom('event_version')
    .select('id')
    .where('slug', '=', base)
    .execute();
  const slug = before?.slug ?? (taken.length ? `${base}-${id.slice(0, 8)}` : base);
  await sql`
    INSERT INTO event_version (id, event_id, slug, kind, name_es, name_en, valid, dated, calendar,
      location, place_id, result, war_id, forms, siege_id, holds, change_id, layer, current)
    SELECT change_id, ${event}, ${slug}, kind, name_es, name_en, valid, dated, calendar, location,
      (SELECT id FROM entity WHERE id = place_id), result, war_id, forms, siege_id, holds, change_id, ${layer}, false
    FROM change_dated_event WHERE change_id = ${id}
  `.execute(tx);
  await sql`
    INSERT INTO event_party (version_id, position, role, name, entity_id, leaders, won)
    SELECT change_id, position, role, name, (SELECT id FROM entity WHERE id = p.entity_id), leaders, won
    FROM change_dated_event_party p WHERE change_id = ${id}
  `.execute(tx);
  await cite(tx, id, sql`event_version_id`, id, locator);
  await stackWhole(tx, 'event_version', event);
  if (event === id) await wakeUp(tx, id);
}

/** The same with a war, its sides and their members. */
async function applyWar(
  tx: Transaction<Schema>,
  { id, nameEs, nameEn, locator }: Published,
  war: string,
  layer: string,
): Promise<void> {
  const before = await tx
    .selectFrom('war_version')
    .select('slug')
    .where('war_id', '=', war)
    .where('current', '=', true)
    .executeTakeFirst();
  if (!before && war !== id) throw new CannotApply('no_entity');
  const base = toSlug(nameEn ?? nameEs ?? '') || id.slice(0, 8);
  const taken = await tx.selectFrom('war_version').select('id').where('slug', '=', base).execute();
  const slug = before?.slug ?? (taken.length ? `${base}-${id.slice(0, 8)}` : base);
  await sql`
    INSERT INTO war_version (id, war_id, slug, kind, name_es, name_en, valid, dated, calendar,
      parent_id, result, holds, change_id, layer, current)
    SELECT change_id, ${war}, ${slug}, kind, name_es, name_en, valid, dated, calendar,
      parent_id, result, holds, change_id, ${layer}, false
    FROM change_war WHERE change_id = ${id}
  `.execute(tx);
  await sql`
    INSERT INTO war_side (version_id, position, side_id, name, won)
    SELECT change_id, position, side_id, name, won FROM change_war_side WHERE change_id = ${id}
  `.execute(tx);
  await sql`
    INSERT INTO war_member (version_id, side, position, name, entity_id, joined, withdrew)
    SELECT change_id, side, position, name, (SELECT id FROM entity WHERE id = m.entity_id), joined, withdrew
    FROM change_war_member m WHERE change_id = ${id}
  `.execute(tx);
  await cite(tx, id, sql`war_version_id`, id, locator);
  await stackWhole(tx, 'war_version', war);
  if (war === id) await wakeUp(tx, id);
}

/** The same with a campaign, its movements and its battles. */
async function applyCampaign(
  tx: Transaction<Schema>,
  { id, nameEs, nameEn, sourceTitle, sourceUrl, locator }: Published,
  campaign: string,
  layer: string,
): Promise<void> {
  const before = await tx
    .selectFrom('campaign_version')
    .select('slug')
    .where('campaign_id', '=', campaign)
    .where('current', '=', true)
    .executeTakeFirst();
  if (!before && campaign !== id) throw new CannotApply('no_entity');
  const base = toSlug(nameEn ?? nameEs ?? '') || id.slice(0, 8);
  const taken = await tx
    .selectFrom('campaign_version')
    .select('id')
    .where('slug', '=', base)
    .execute();
  const slug = before?.slug ?? (taken.length ? `${base}-${id.slice(0, 8)}` : base);
  await sql`
    INSERT INTO campaign_version (id, campaign_id, slug, name_es, name_en, valid, dated, calendar,
      war_id, side_id, side_name, leaders, result, holds, change_id, layer, current)
    SELECT change_id, ${campaign}, ${slug}, name_es, name_en, valid, dated, calendar,
      war_id, side_id, side_name, leaders, result, holds, change_id, ${layer}, false
    FROM change_campaign WHERE change_id = ${id}
  `.execute(tx);
  // Each movement says where it comes from, also when it is the same place as the campaign.
  await sql`
    INSERT INTO campaign_movement (version_id, position, name, geom, medium, departed, arrived,
      source_title, source_url, locator)
    SELECT change_id, position, name, geom, medium, departed, arrived,
      coalesce(source_title, ${sourceTitle}),
      CASE WHEN source_title IS NULL THEN nullif(${sourceUrl}::text, '') ELSE source_url END,
      coalesce(locator, ${locator})
    FROM change_campaign_movement WHERE change_id = ${id}
  `.execute(tx);
  await sql`
    INSERT INTO campaign_event (version_id, event_id)
    SELECT change_id, event_id FROM change_campaign_event WHERE change_id = ${id}
  `.execute(tx);
  await cite(tx, id, sql`campaign_version_id`, id, locator);
  await stackWhole(tx, 'campaign_version', campaign);
  if (campaign === id) await wakeUp(tx, id);
}

/** All the stages of a state. The ones that stay as they were keep their source. */
async function applyStages(
  tx: Transaction<Schema>,
  { id, locator }: Published,
  state: string,
  layer: string,
): Promise<void> {
  await tx
    .insertInto('stage_version')
    .values({ id, entity_id: state, layer, current: false, change_id: id })
    .execute();
  await sql`
    INSERT INTO stage
      (version_id, position, parent, name_es, name_en, valid, description, source_id, locator)
    SELECT ${id}, s.position, s.parent, s.name_es, s.name_en, s.valid, s.description,
      coalesce(before.source_id, ${id}), coalesce(before.locator, ${locator})
    FROM change_stage s
    LEFT JOIN LATERAL (
      SELECT source_id, locator FROM stage JOIN stage_version v ON v.id = version_id
      WHERE v.entity_id = ${state} AND v.current
        AND (name_es, name_en, valid) = (s.name_es, s.name_en, s.valid)
        AND description IS NOT DISTINCT FROM s.description
      LIMIT 1
    ) AS before ON true
    WHERE s.change_id = ${id}
  `.execute(tx);
  await stackWhole(tx, 'stage_version', state);
}

async function applyColour(
  tx: Transaction<Schema>,
  { id }: Published,
  entity: string,
  layer: string,
): Promise<void> {
  // The one that it had before the first change, to give it back.
  await sql`
    INSERT INTO colour_version (entity_id, layer, hue, shade)
    SELECT id, 0, hue, shade FROM entity WHERE id = ${entity}
    ON CONFLICT DO NOTHING
  `.execute(tx);
  await sql`
    INSERT INTO colour_version (entity_id, layer, hue, shade, change_id)
    SELECT ${entity}, ${layer}, hue, shade, ${id} FROM change_colour WHERE change_id = ${id}
  `.execute(tx);
  await stackColours(tx, entity);
}

/** What the card says of an entity. Its source is the one of the change. */
async function applyDescription(
  tx: Transaction<Schema>,
  change: Published,
  entity: string,
  layer: string,
): Promise<void> {
  const own = sql`(SELECT description FROM change_description WHERE change_id = ${change.id})`;
  await describe(tx, change, entity, layer, own);
}

async function describe(
  tx: Transaction<Schema>,
  { id }: Published,
  entity: string,
  layer: string,
  description: RawBuilder<unknown>,
): Promise<void> {
  await sql`
    INSERT INTO description_version (entity_id, layer, description, change_id)
    VALUES (${entity}, ${layer}, ${description}, ${id})
  `.execute(tx);
  await stackDescriptions(tx, entity);
}

/** Its borders and its links stay as they are. Only what they mean changes. */
async function applyKind(
  tx: Transaction<Schema>,
  { id }: Published,
  entity: string,
  layer: string,
): Promise<void> {
  // The one that it had before the first change, to give it back.
  await sql`
    INSERT INTO kind_version (entity_id, layer, kind, is_culture)
    SELECT id, 0, kind, is_culture FROM entity WHERE id = ${entity}
    ON CONFLICT DO NOTHING
  `.execute(tx);
  await sql`
    INSERT INTO kind_version (entity_id, layer, kind, is_culture, change_id)
    SELECT ${entity}, ${layer}, kind, is_culture, ${id} FROM change_kind WHERE change_id = ${id}
  `.execute(tx);
  await settleKind(tx, entity);
}

/**
 * One state takes the years of another, which leaves the map. What it takes are copies, with their
 * sources, and only in the years that it did not have: in the others its own borders stay.
 */
async function applyMerge(
  tx: Transaction<Schema>,
  { id, intoId }: Published,
  entity: string,
  layer: string,
): Promise<void> {
  if (intoId === null) throw new CannotApply('no_entity');
  await requireEntity(tx, intoId);
  await affectState(tx, entity);
  await sql`
    CREATE TEMP TABLE taken ON COMMIT DROP AS
    SELECT coalesce(range_agg(valid) FILTER (WHERE entity_id = ${entity}), '{}')
      - coalesce(range_agg(valid) FILTER (WHERE entity_id = ${intoId}), '{}') AS years
    FROM territory_version WHERE hypothesis = 'main' AND status = 'published'
  `.execute(tx);
  // They keep their layer: they are not newer than the borders of the neighbours.
  await sql`
    WITH copy AS MATERIALIZED (
      SELECT gen_random_uuid() AS id, t.id AS original, period AS valid, geom, border_precision,
        composed, layer
      FROM territory_version t, taken, LATERAL unnest(t.shown * taken.years) AS period
      WHERE entity_id = ${entity} AND hypothesis = 'main' AND status = 'published'
    ), saved AS (
      INSERT INTO territory_version
        (id, entity_id, valid, geom, border_precision, composed, status, change_id, layer, shown)
      SELECT id, ${intoId}, valid, geom, border_precision, composed, 'published', ${id}, layer, '{}'
      FROM copy RETURNING id
    )
    INSERT INTO citation (source_id, territory_version_id, locator)
    SELECT source_id, copy.id, locator
    FROM saved JOIN copy USING (id) JOIN citation ON territory_version_id = copy.original
  `.execute(tx);
  await stackTerritories(tx, intoId);
  // In those years it is still called what it was, unless someone has said how it was called then.
  await sql`
    WITH named AS (
      SELECT lang, name, shown FROM name_version WHERE entity_id = ${entity}
      UNION ALL
      -- Without a name in a language it was called by the English one, and not as the other.
      SELECT other.lang, name, shown
      FROM name_version, (
        SELECT lang FROM name_version WHERE entity_id = ${intoId}
        EXCEPT SELECT lang FROM name_version WHERE entity_id = ${entity}
      ) AS other
      WHERE entity_id = ${entity} AND name_version.lang = 'en'
    )
    INSERT INTO name_version (entity_id, lang, name, valid, change_id, layer, shown)
    SELECT ${intoId}, n.lang, n.name, period, ${id}, ${layer}, '{}'
    FROM named n, taken, LATERAL unnest(n.shown * taken.years - coalesce((
      SELECT range_agg(own.valid) FROM name_version own
      WHERE own.entity_id = ${intoId} AND own.lang = n.lang AND own.layer > 0
    ), '{}')) AS period
  `.execute(tx);
  await stackNames(tx, intoId);
  // The states of the cities come from the borders. What it belonged to only counts in those years.
  await sql`
    WITH copy AS MATERIALIZED (
      SELECT gen_random_uuid() AS id, r.id AS original, type, holds, attributes, period AS valid,
        CASE subject_id WHEN ${entity} THEN ${intoId}::uuid ELSE subject_id END AS subject_id,
        CASE object_id WHEN ${entity} THEN ${intoId}::uuid ELSE object_id END AS object_id
      FROM entity_relation r, taken, LATERAL unnest(CASE
        WHEN subject_id = ${entity} AND type IN (${sql.join(HOLDING)}) THEN shown * taken.years
        ELSE shown
      END) AS period
      WHERE ${entity} IN (subject_id, object_id) AND ${intoId} NOT IN (subject_id, object_id)
        AND NOT attributes ? 'derived'
    ), saved AS (
      INSERT INTO entity_relation
        (id, subject_id, object_id, type, valid, holds, attributes, change_id, layer, shown)
      SELECT id, subject_id, object_id, type, valid, holds, attributes, ${id}, ${layer}, '{}'
      FROM copy RETURNING id
    )
    INSERT INTO citation (source_id, entity_relation_id, locator)
    SELECT source_id, copy.id, locator
    FROM saved JOIN copy USING (id) JOIN citation ON entity_relation_id = copy.original
  `.execute(tx);
  await stackLinks(tx, intoId);
  await sql`DROP TABLE taken`.execute(tx);
  await sql`
    UPDATE entity SET status = 'merged', merged_into = ${intoId} WHERE id = ${entity}
  `.execute(tx);
}

/** The copies are already gone, and the one that was merged comes back as it was. */
async function separate(
  tx: Transaction<Schema>,
  { intoId }: Published,
  entity: string,
): Promise<void> {
  await sql`
    UPDATE entity SET status = 'published', merged_into = NULL WHERE id = ${entity}
  `.execute(tx);
  if (intoId === null) return;
  await stackTerritories(tx, intoId);
  await stackNames(tx, intoId);
  await stackLinks(tx, intoId);
  await affectState(tx, entity);
}

/** The cities that its borders surround, and the ones that someone has given to it. */
async function affectState(tx: Transaction<Schema>, state: string): Promise<void> {
  const life = await sql<{ years: string | null }>`
    SELECT range_merge(range_agg(valid))::text AS years FROM territory_version
    WHERE entity_id = ${state}
  `.execute(tx);
  await findAffected(tx, state, life.rows[0]?.years ?? 'empty');
  const { rows } = await sql<{ city: string }>`
    SELECT DISTINCT subject_id AS city FROM entity_relation
    WHERE object_id = ${state} AND type = 'located_in' AND NOT attributes ? 'derived'
  `.execute(tx);
  for (const { city } of rows) await affect(tx, city);
}

/** All the relations of a state, except the ones of its cities. */
const stackLinks = (tx: Transaction<Schema>, entity: string) =>
  stackRelations(tx, sql`r.type <> 'located_in' AND ${entity} IN (r.subject_id, r.object_id)`);

/** The cities belong to the states, also the ones of a region. */
async function settleKind(tx: Transaction<Schema>, entity: string): Promise<void> {
  await stackKinds(tx, entity);
  await findAffected(tx, entity, '(,)');
}

async function applyRelation(
  tx: Transaction<Schema>,
  change: Published,
  subject: string,
  layer: string,
): Promise<void> {
  const { id, type, objectId, holds, valid, locator } = change;
  if (type === null || objectId === null) throw new CannotApply('no_entity');
  await requireEntity(tx, objectId);
  const { id: relation } = await tx
    .insertInto('entity_relation')
    .values({
      ...{ subject_id: subject, object_id: objectId, type, valid, holds: holds ?? true },
      ...{ change_id: id, layer, shown: '{}' },
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  await cite(tx, id, sql`entity_relation_id`, relation, locator);
  await settleRelation(tx, change, subject);
}

/** What a change of a relation moves: the ones of its type between the same two. */
async function settleRelation(
  tx: Transaction<Schema>,
  { type, objectId }: Published,
  subject: string,
): Promise<void> {
  if (type === 'located_in') {
    await affect(tx, subject);
    return;
  }
  await stackRelations(
    tx,
    sql`r.type = ${type} AND ((r.subject_id = ${subject} AND r.object_id = ${objectId})
      OR (r.subject_id = ${objectId} AND r.object_id = ${subject}))`,
  );
  // The cities of a region go with it to another state.
  const { rows } = await sql`
    SELECT FROM entity WHERE id = ${subject} AND kind = 'region'
  `.execute(tx);
  if (!rows.length || type === null || !HOLDING.includes(type)) return;
  await findAffected(tx, subject, '(,)');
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
