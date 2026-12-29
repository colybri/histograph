import type { Database, MigrationCause, RouteKind } from '@histograph/db';
import { type Calendar, fromEdtf, type HistoricalDate } from '@histograph/domain';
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
  /** The first of its goods. */
  resource: string | null;
  /** The address and the name of the larger one, if it is on the map. */
  parentSlug: string | null;
  parentName: string | null;
  warSlug: string | null;
  warName: string | null;
  causes: MigrationCause[];
  /** Whether it advances, like a voyage, instead of being in use for some years. */
  journey: boolean;
  /** Of the dates of its legs and its stops. */
  calendar: Calendar;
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
export interface OwnSource {
  title: string;
  url: string | null;
  locator: string;
}
export interface RouteLeg extends Period, LegDetails {
  line: LineString;
  /** In Spanish. The ones with the same one go together. */
  branch: string | null;
  stage: string | null;
  /** Only in a journey. */
  departed: HistoricalDate | null;
  arrived: HistoricalDate | null;
  /** Nothing for the one of the route. */
  source: OwnSource | null;
}
export const PARTICIPANT_ROLES = [
  ...(['controlled', 'built', 'promoted', 'travelled', 'suffered'] as const),
];
export type ParticipantRole = (typeof PARTICIPANT_ROLES)[number];
/** Who took part in it: a state, or a person or a people by their name. */
export interface RouteState extends Period {
  /** Nothing if it is not a state, or if it is no longer on the map. */
  slug: string | null;
  /** The change that adds it, if it is not on the map yet. */
  addedBy: string | null;
  name: string;
  /** Whether it is only a name, and not a state. */
  isNamed: boolean;
  /** Nothing if nobody has said it. */
  role: ParticipantRole | null;
}
export type StopRole = 'origin' | 'stop' | 'destination';
export interface RouteStop {
  role: StopRole;
  /** The ones of its city or its site, if it is one of the map. */
  slug: string | null;
  addedBy: string | null;
  isNamed: boolean;
  name: string;
  /** Nothing if its city is no longer on the map. */
  longitude: number | null;
  latitude: number | null;
  date: HistoricalDate | null;
}

export interface RouteGood {
  /** In Spanish. */
  name: string;
  /** From where the route starts to where it ends, or the other way. */
  direction: LegDetails['direction'];
  /** The place of the only leg that it went along, from 1. */
  leg: number | null;
}
export interface RouteFigure extends Period {
  quantity: number;
  /** In Spanish. */
  unit: string;
  /** Nothing for the one of the route. */
  source: OwnSource | null;
}
export const CAUSES = [
  ...(['climatic', 'economic', 'war', 'forced'] as const),
] satisfies MigrationCause[];

const select = sql`
  SELECT version_id AS id, route.slug, kind, subtype, subtype_name AS "subtypeName",
    other_kinds AS "otherKinds", name_es AS name, name_en AS "englishName", description, resource,
    journey, calendar, causes, larger.slug AS "parentSlug", larger.name AS "parentName",
    fought.slug AS "warSlug", fought.name AS "warName",
    ${years(sql`valid`)}
  FROM route
  LEFT JOIN LATERAL (
    SELECT r.slug, r.name_es AS name FROM route r WHERE r.id = route.parent_id
  ) AS larger ON true
  LEFT JOIN LATERAL (
    SELECT w.slug, w.name_es AS name FROM war w WHERE w.id = route.war_id
  ) AS fought ON true
`;

export async function listRoutes(database: Database): Promise<Route[]> {
  const { rows } = await sql<Route>`${select} ORDER BY name_es, route.slug`.execute(database);
  return rows.map(toPeriod);
}

export async function findRoute(database: Database, slug: string): Promise<Route | null> {
  const { rows } = await sql<Route>`${select} WHERE route.slug = ${slug}`.execute(database);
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
  const { rows } = await sql<
    Omit<RouteLeg, 'line' | 'departed' | 'arrived'> &
      Record<'line', string> &
      Record<'departed' | 'arrived', string | null>
  >`
    SELECT ST_AsGeoJSON(geom, 5) AS line, medium, certainty, direction, importance, branch, stage,
      departed, arrived, CASE WHEN source_title IS NOT NULL THEN
        json_build_object('title', source_title, 'url', source_url, 'locator', locator) END AS source,
      ${years(valid)}
    FROM ${from} ORDER BY position
  `.execute(database);
  return rows.map(({ line, departed, arrived, ...row }) => ({
    ...{ ...toPeriod(row), line: JSON.parse(line) },
    ...{ departed: readDate(departed), arrived: readDate(arrived) },
  }));
}

/** The calendar does not change what is written. */
const readDate = (text: string | null) => (text ? fromEdtf(text, 'julian').first : null);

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
      coalesce(linked.written, name_of(e.id, 'es'), name_of(e.id, 'en'), e.slug, adding.new_name_es, '') AS name,
      linked.written IS NOT NULL AS "isNamed", linked.*
    FROM (
      SELECT position, s.entity_id AS own, current_entity(s.entity_id) AS entity,
        s.name AS written, s.role, ${years(valid)}
      FROM ${from}
    ) AS linked
    LEFT JOIN entity e ON e.id = linked.entity
    -- What a change adds takes its id.
    LEFT JOIN change adding ON adding.id = linked.own AND e.id IS NULL
      AND adding.new_name_es IS NOT NULL
    ORDER BY position
  `.execute(database);
  return rows.map(({ slug, addedBy, name, isNamed, role, from: first, to }) =>
    toPeriod({ slug, addedBy, name, isNamed, role, from: first, to }),
  );
}

export const stopsOfRoute = (database: Database, version: string) =>
  stops(database, sql`route_stop WHERE version_id = ${version}`);
export const stopsOfRouteChange = (database: Database, change: string) =>
  stops(database, sql`change_route_stop WHERE change_id = ${change}`);

async function stops(database: Database, from: RawBuilder<unknown>): Promise<RouteStop[]> {
  const { rows } = await sql<Omit<RouteStop, 'date'> & { dated: string | null }>`
    SELECT own.role, own.dated, e.slug, adding.id AS "addedBy", own.name IS NOT NULL AS "isNamed",
      coalesce(own.name, name_of(e.id, 'es'), name_of(e.id, 'en'), e.slug, adding.new_name_es, '') AS name,
      ST_X(place.location) AS longitude, ST_Y(place.location) AS latitude
    FROM (SELECT *, current_entity(entity_id) AS entity FROM ${from}) AS own
    LEFT JOIN entity e ON e.id = own.entity
    -- What a change adds takes its id.
    LEFT JOIN change adding ON adding.id = own.entity_id AND e.id IS NULL
      AND adding.new_name_es IS NOT NULL
    CROSS JOIN LATERAL (SELECT coalesce(
      own.location,
      (SELECT location FROM city WHERE city.entity_id = e.id LIMIT 1),
      (SELECT location FROM change_city WHERE change_id = adding.id)
    ) AS location) AS place
    ORDER BY position
  `.execute(database);
  return rows.map(({ dated, ...stop }) => ({ ...stop, date: readDate(dated) }));
}

export const goodsOfRoute = (database: Database, version: string) =>
  goods(database, sql`route_good WHERE version_id = ${version}`);
export const goodsOfRouteChange = (database: Database, change: string) =>
  goods(database, sql`change_route_good WHERE change_id = ${change}`);

async function goods(database: Database, from: RawBuilder<unknown>): Promise<RouteGood[]> {
  const { rows } = await sql<RouteGood>`
    SELECT name, direction, leg + 1 AS leg FROM ${from} ORDER BY position
  `.execute(database);
  return rows;
}

export const figuresOfRoute = (database: Database, version: string) =>
  figures(database, sql`f.valid`, sql`route_figure f WHERE version_id = ${version}`);
export const figuresOfRouteChange = (database: Database, change: string) =>
  figures(
    database,
    sql`coalesce(f.valid, r.valid)`,
    sql`change_route_figure f JOIN change_route r USING (change_id) WHERE change_id = ${change}`,
  );

async function figures(
  database: Database,
  valid: RawBuilder<unknown>,
  from: RawBuilder<unknown>,
): Promise<RouteFigure[]> {
  const { rows } = await sql<RouteFigure>`
    SELECT quantity::float8 AS quantity, unit, CASE WHEN source_title IS NOT NULL THEN
        json_build_object('title', source_title, 'url', source_url, 'locator', locator) END AS source,
      ${years(valid)}
    FROM ${from} ORDER BY position
  `.execute(database);
  return rows.map(toPeriod);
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
