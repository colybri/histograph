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
