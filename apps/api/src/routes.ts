import type { Database, RouteKind } from '@histograph/db';
import { type RawBuilder, sql } from 'kysely';
import { isPoint } from './borders.ts';
import { badInput } from './errors.ts';
import { type Period, toPeriod, years } from './period.ts';

export type { RouteKind };

/** A route or a river. It is not an entity: it only has legs, years and states. */
export interface Route extends Period {
  id: string;
  slug: string;
  kind: RouteKind;
  /** The code of one of the ones of its class, and its name in Spanish. */
  subtype: string | null;
  subtypeName: string | null;
  /** The other classes that it also belongs to. */
  otherKinds: RouteKind[];
  name: string;
  englishName: string | null;
  description: string | null;
  resource: string | null;
}

/** GeoJSON, in degrees. */
export interface LineString {
  type: 'LineString';
  coordinates: number[][];
}
export const MEDIUMS = ['land', 'sea', 'river', 'rail'] as const;
export const CERTAINTIES = ['known', 'approximate', 'supposed'] as const;
export const DIRECTIONS = ['forward', 'backward', 'both', 'none'] as const;
export interface LegDetails {
  medium: (typeof MEDIUMS)[number];
  certainty: (typeof CERTAINTIES)[number];
  /** As its line goes, or the other way. */
  direction: (typeof DIRECTIONS)[number];
  /** How thick it is, from 1 to 3. */
  importance: number;
}
export interface RouteLeg extends Period, LegDetails {
  line: LineString;
}
export interface RouteState extends Period {
  /** Nothing if it is no longer on the map. */
  slug: string | null;
  /** The change that adds it, if it is not on the map yet. */
  addedBy: string | null;
  name: string;
}

const select = sql`
  SELECT version_id AS id, slug, kind, subtype, subtype_name AS "subtypeName",
    other_kinds AS "otherKinds", name_es AS name, name_en AS "englishName", description, resource,
    ${years(sql`valid`)}
  FROM route
`;

export async function listRoutes(database: Database): Promise<Route[]> {
  const { rows } = await sql<Route>`${select} ORDER BY name_es, slug`.execute(database);
  return rows.map(toPeriod);
}

export async function findRoute(database: Database, slug: string): Promise<Route | null> {
  const { rows } = await sql<Route>`${select} WHERE slug = ${slug}`.execute(database);
  return rows[0] ? toPeriod(rows[0]) : null;
}

export const legsOfRoute = (database: Database, version: string) =>
  legs(database, sql`l.valid`, sql`route_leg l WHERE version_id = ${version}`);
export const legsOfRouteChange = (database: Database, change: string) =>
  legs(
    database,
    sql`coalesce(l.valid, r.valid)`,
    sql`change_route_leg l JOIN change_route r USING (change_id) WHERE change_id = ${change}`,
  );

async function legs(
  database: Database,
  valid: RawBuilder<unknown>,
  from: RawBuilder<unknown>,
): Promise<RouteLeg[]> {
  const { rows } = await sql<Period & LegDetails & { line: string }>`
    SELECT ST_AsGeoJSON(geom, 5) AS line, medium, certainty, direction, importance, ${years(valid)} FROM ${from} ORDER BY position
  `.execute(database);
  return rows.map(({ line, ...row }) => ({ ...toPeriod(row), line: JSON.parse(line) }));
}

export const statesOfRoute = (database: Database, version: string) =>
  states(database, sql`s.valid`, sql`route_state s WHERE version_id = ${version}`);
export const statesOfRouteChange = (database: Database, change: string) =>
  states(
    database,
    sql`coalesce(s.valid, r.valid)`,
    sql`change_route_state s JOIN change_route r USING (change_id) WHERE change_id = ${change}`,
  );

async function states(
  database: Database,
  valid: RawBuilder<unknown>,
  from: RawBuilder<unknown>,
): Promise<RouteState[]> {
  const { rows } = await sql<RouteState>`
    SELECT e.slug, adding.id AS "addedBy",
      coalesce(name_of(e.id, 'es'), name_of(e.id, 'en'), e.slug, adding.new_name_es, '') AS name, linked.*
    FROM (SELECT position, s.entity_id AS own, current_entity(s.entity_id) AS entity, ${years(valid)} FROM ${from}) AS linked
    LEFT JOIN entity e ON e.id = linked.entity
    -- What a change adds takes its id.
    LEFT JOIN change adding ON adding.id = linked.own AND e.id IS NULL
      AND adding.new_name_es IS NOT NULL
    ORDER BY position
  `.execute(database);
  return rows.map(({ slug, addedBy, name, from: first, to }) =>
    toPeriod({ slug, addedBy, name, from: first, to }),
  );
}

/** For each leg. The longest river of the map of today has fewer. */
const MAX_POINTS = 5_000;
const wrong = (message: string) => badInput(message, { problem: 'wrong_shape' });

/** Without the points that repeat the one before. */
export function readLine(value: unknown): LineString {
  const { type, coordinates } = (value ?? {}) as Partial<LineString>;
  if (type !== 'LineString' || !Array.isArray(coordinates)) {
    throw wrong('A leg must be a GeoJSON LineString');
  }
  if (coordinates.length > MAX_POINTS) throw wrong(`A leg has more than ${MAX_POINTS} points`);
  if (!coordinates.every(isPoint)) {
    throw wrong('A point must be [longitude, latitude], in degrees');
  }
  const line = coordinates.filter(
    ([x, y], i) => i === 0 || x !== coordinates[i - 1]?.[0] || y !== coordinates[i - 1]?.[1],
  );
  if (line.length < 2) throw wrong('A leg needs two points');
  return { type, coordinates: line };
}
