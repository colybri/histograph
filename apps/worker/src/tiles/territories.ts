import type { Database } from '@histograph/db';
import { toPostgresRange } from '@histograph/domain';
import { sql } from 'kysely';
import type { Period } from './epochs.ts';
import { buildTiles } from './tippecanoe.ts';

/**
 * What the map needs to know about the territories of an epoch, besides their shape. Rows are
 * lists, because names of fields would double the size.
 */
export interface EpochIndex {
  entities: [slug: string, name: string][];
  territories: [
    /** The id of its shape in the tiles. */
    id: number,
    from: number,
    to: number,
    /** Position in `entities`. */
    entity: number,
    /** Position in `entities` of the realm that it belongs to, or of the state of a region, or -1. */
    realm: number,
    /** 1 if the map draws its members instead. */
    composed: 0 | 1,
    areaKm2: number,
    /** Where its name fits best, and the radius of the free circle there, in world widths. */
    longitude: number,
    latitude: number,
    radius: number,
    /** Only a region has it. */
    region?: 1,
  ][];
}

/** PostgreSQL has no year zero, so its 1 BC is -1. */
const yearOf = (date: ReturnType<typeof sql>) =>
  sql<number>`(extract(year FROM ${date}) + (extract(year FROM ${date}) < 0)::int)::int`;

/** The years of every drawn territory. */
export async function readPeriods(database: Database): Promise<Period[]> {
  const { rows } = await sql<Period>`
    SELECT ${yearOf(sql`lower(valid)`)} AS "from", ${yearOf(sql`upper(valid) - 1`)} AS "to"
    FROM map_territory
  `.execute(database);
  return rows;
}

/**
 * One row per territory drawn in those epochs. Finding where its name fits takes most of the
 * time.
 */
export async function prepareTerritories(
  database: Database,
  epochs: readonly Period[],
): Promise<void> {
  const years = epochs.map(({ from, to }) => toPostgresRange(from, to));
  await sql`DROP TABLE IF EXISTS pg_temp.tile_territory`.execute(database);
  await sql`
    CREATE TEMP TABLE tile_territory AS
    SELECT t.id, t.entity_id, t.composed, t.area_km2, t.geom, named.valid,
      t.border_precision <> 'approximate' AS exact,
      ${yearOf(sql`lower(named.valid)`)} AS from_year,
      ${yearOf(sql`upper(named.valid) - 1`)} AS to_year,
      e.slug, coalesce(es.name, en.name, e.slug) AS name,
      e.kind = 'region' AS region,
      -- A region goes with the state that has it.
      CASE WHEN e.kind <> 'region' THEN realm.slug
        WHEN painted.id <> e.id THEN painted.slug END AS realm,
      coalesce(realm.hue, painted.hue) AS hue,
      CASE WHEN t.realm_id IS NULL THEN 1 ELSE painted.shade END AS shade,
      ST_Transform(label.center, 4326) AS label, label.radius / 40075016.7 AS radius
    FROM map_territory t
    JOIN entity e ON e.id = t.entity_id
    JOIN entity painted ON painted.id = t.painted_as
    LEFT JOIN entity realm ON realm.id = t.realm_id
    -- The same borders go once for each name that the state had while it kept them.
    CROSS JOIN LATERAL (
      SELECT daterange(day, lead(day, 1, upper(t.valid)) OVER (ORDER BY day)) AS valid
      FROM (
        SELECT lower(t.valid) AS day
        UNION SELECT unnest(ARRAY[lower(n.valid), upper(n.valid)])
        FROM entity_name n WHERE n.entity_id = e.id AND n.valid && t.valid
      ) AS days WHERE t.valid @> day
    ) AS named
    LEFT JOIN entity_name es ON es.entity_id = e.id AND es.lang = 'es' AND es.valid @> lower(named.valid)
    LEFT JOIN entity_name en ON en.entity_id = e.id AND en.lang = 'en' AND en.valid @> lower(named.valid)
    CROSS JOIN LATERAL (
      SELECT ST_Transform(ST_ClipByBox2D(part.geom, ST_MakeEnvelope(-180, -85, 180, 85, 4326)), 3857) AS geom
      FROM ST_Dump(t.geom) AS part ORDER BY ST_Area(part.geom) DESC LIMIT 1
    ) main
    CROSS JOIN LATERAL ST_MaximumInscribedCircle(ST_SimplifyPreserveTopology(main.geom, 2000)) AS label
    WHERE t.valid && (SELECT range_agg(years) FROM unnest(${years}::daterange[]) AS years)
  `.execute(database);
  await sql`CREATE INDEX ON tile_territory USING gist (valid)`.execute(database);
  await sql`ANALYZE tile_territory`.execute(database);
}

interface Row {
  id: number;
  from: number;
  to: number;
  slug: string;
  name: string;
  realm: string | null;
  region: boolean;
  composed: boolean;
  area: number;
  longitude: number;
  latitude: number;
  radius: number;
  hue: number;
  shade: number;
  exact: boolean;
  geometry: string;
}

/** Returns nothing for an epoch without territories, such as the first centuries. */
export async function buildEpoch(
  database: Database,
  epoch: Period,
): Promise<{ tiles: Buffer; index: EpochIndex } | undefined> {
  const { rows } = await sql<Row>`
    SELECT row_number() OVER o::int AS id, from_year AS "from", to_year AS "to", slug, name,
      realm, region, composed, area_km2 AS area,
      ST_X(label) AS longitude, ST_Y(label) AS latitude, radius, hue, shade, exact,
      ST_AsGeoJSON(geom, 5) AS geometry
    FROM tile_territory
    WHERE valid && ${toPostgresRange(epoch.from, epoch.to)}::daterange
    -- The large ones go first, so that the small ones end up on top.
    WINDOW o AS (ORDER BY area_km2 DESC, slug, from_year)
    ORDER BY id
  `.execute(database);

  if (!rows.length) return undefined;

  const feature = (row: Row) =>
    `{"type":"Feature","id":${row.id},"properties":{"hue":${row.hue},"shade":${row.shade},"exact":${row.exact}},"geometry":${row.geometry}}`;
  const tiles = await buildTiles(
    [
      { name: 'territories', features: rows.filter((r) => !r.composed).map(feature) },
      { name: 'realms', features: rows.filter((r) => r.composed).map(feature) },
    ],
    // Every polygon stays, however small: a state cannot vanish when the map zooms out.
    ['-Z0', '-z6', '--no-feature-limit', '--no-tile-size-limit', '--no-tiny-polygon-reduction']
      .concat('--preserve-input-order')
      // The border between two states has to stay the same line for both.
      .concat('--no-simplification-of-shared-nodes'),
  );
  return { tiles, index: toIndex(rows) };
}

const round = (value: number, digits: number) => Number(value.toFixed(digits));

/** What the map needs to know of each territory, apart from its shape. */
export function toIndex(
  rows: readonly Omit<Row, 'hue' | 'shade' | 'exact' | 'geometry'>[],
): EpochIndex {
  const entities: EpochIndex['entities'] = [];
  // One for each name, because a state can change it in the middle of an epoch.
  const positions = new Map<string, number>();
  const states = new Map<string, number>();
  const called = ({ slug, name }: { slug: string; name: string }) => `${slug} ${name}`;
  for (const row of rows) {
    if (positions.has(called(row))) continue;
    const position = entities.push([row.slug, row.name]) - 1;
    positions.set(called(row), position);
    if (!states.has(row.slug)) states.set(row.slug, position);
  }
  const territories = rows.map((row): EpochIndex['territories'][number] => [
    row.id,
    row.from,
    row.to,
    positions.get(called(row)) ?? -1,
    // Whatever its name each year. It can fall outside the epoch when only its members reach it.
    row.realm === null ? -1 : (states.get(row.realm) ?? -1),
    row.composed ? 1 : 0,
    Math.round(row.area),
    round(row.longitude, 3),
    round(row.latitude, 3),
    round(row.radius, 6),
    ...((row.region ? [1] : []) as [1?]),
  ]);
  return { entities, territories };
}
