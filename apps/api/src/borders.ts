import type { Database } from '@histograph/db';
import { toPostgresDate } from '@histograph/domain';
import { sql } from 'kysely';
import { badInput } from './errors.ts';

/** GeoJSON, in degrees. */
export interface MultiPolygon {
  type: 'MultiPolygon';
  coordinates: number[][][][];
}

/** The largest state of the main source has 7272. */
const MAX_POINTS = 50_000;

const wrong = (message: string) => badInput(message, { problem: 'wrong_shape' });

/** Only checks the form. PostGIS repairs the polygons that cross themselves. */
export function readMultiPolygon(value: unknown): MultiPolygon {
  const { type, coordinates } = (value ?? {}) as Partial<MultiPolygon>;
  if (type !== 'MultiPolygon' || !Array.isArray(coordinates) || !coordinates.length) {
    throw wrong('The borders must be a GeoJSON MultiPolygon');
  }
  let points = 0;
  for (const polygon of coordinates) {
    if (!Array.isArray(polygon) || !polygon.length) throw wrong('A polygon has no rings');
    for (const ring of polygon) {
      if (!Array.isArray(ring) || ring.length < 4) throw wrong('A ring needs four points');
      points += ring.length;
      if (points > MAX_POINTS) throw wrong(`The borders have more than ${MAX_POINTS} points`);
      if (!ring.every(isPoint)) throw wrong('A point must be [longitude, latitude], in degrees');
      const [first, last] = [ring[0], ring.at(-1)];
      if (first?.[0] !== last?.[0] || first?.[1] !== last?.[1]) {
        throw wrong('A ring must end where it starts');
      }
    }
  }
  return { type, coordinates };
}

export const isPoint = (point: unknown): boolean =>
  Array.isArray(point) &&
  point.length === 2 &&
  Number.isFinite(point[0]) &&
  Number.isFinite(point[1]) &&
  Math.abs(point[0]) <= 180 &&
  Math.abs(point[1]) <= 90;

/** The borders that the map shows for a state in a year. */
export async function bordersOf(
  database: Database,
  entity: string,
  year: number,
): Promise<MultiPolygon | null> {
  const { rows } = await sql<{ borders: string }>`
    SELECT ST_AsGeoJSON(geom, 5) AS borders FROM territory_version
    WHERE entity_id = ${entity} AND status = 'published' AND hypothesis = 'main'
      AND shown @> ${toPostgresDate(year)}::date
  `.execute(database);
  return rows[0] ? JSON.parse(rows[0].borders) : null;
}

/** What some borders would do to the ones that the map shows in a year. */
export interface LandChange {
  before: MultiPolygon;
  /** Nothing if it is the same land, like the next one. */
  gained: MultiPolygon | null;
  lost: MultiPolygon | null;
  gainedKm2: number;
  lostKm2: number;
}

/** In degrees, about a metre, as the borders that the panel draws are rounded. */
const GRID = 0.00001;
/**
 * In metres. Rounding leaves slivers all along the borders that have not moved, much longer than
 * wide. A piece of land as small as the Vatican is far from it.
 */
const SLIVER = 5;
const landOf = (one: 'p' | 't', other: 'p' | 't') => sql`(
  SELECT ST_Collect(part.geom) FROM ST_Dump(ST_CollectionExtract(
    ST_Difference(${sql.ref(`${one}.geom`)}, ${sql.ref(`${other}.geom`)}, ${GRID}::float8), 3
  )) AS part
  WHERE ST_Area(part.geom::geography) > ${SLIVER}::float8 * ST_Perimeter(part.geom::geography)
)`;

/** Nothing if the map has no borders of the same state in that year. */
export async function landChangeOf(
  database: Database,
  change: string,
  year: number,
): Promise<LandChange | null> {
  const { rows } = await sql<
    Record<'gained' | 'lost', string | null> & {
      before: string;
      gainedKm2: number;
      lostKm2: number;
    }
  >`
    WITH land AS MATERIALIZED (
      SELECT t.geom AS before, ${landOf('p', 't')} AS gained, ${landOf('t', 'p')} AS lost
      FROM change c JOIN change_territory p ON p.change_id = c.id
      JOIN territory_version t ON t.entity_id = c.entity_id AND t.status = 'published'
        AND t.hypothesis = 'main' AND t.shown @> ${toPostgresDate(year)}::date
      WHERE c.id = ${change}
    )
    SELECT ST_AsGeoJSON(before, 5) AS before, ST_AsGeoJSON(ST_Multi(gained), 5) AS gained,
      ST_AsGeoJSON(ST_Multi(lost), 5) AS lost, coalesce(ST_Area(gained::geography), 0) / 1e6 AS "gainedKm2",
      coalesce(ST_Area(lost::geography), 0) / 1e6 AS "lostKm2"
    FROM land
  `.execute(database);
  const [row] = rows;
  if (!row) return null;
  const read = (borders: string | null): MultiPolygon | null => borders && JSON.parse(borders);
  return {
    ...row,
    ...{ before: JSON.parse(row.before), gained: read(row.gained), lost: read(row.lost) },
  };
}
