import type { Database, MigrationCause, RouteKind } from '@histograph/db';
import {
  type Calendar,
  fromEdtf,
  fromPostgresYear,
  type HistoricalDate,
  type Span,
  scheduleLegs,
} from '@histograph/domain';
import { sql } from 'kysely';

/** All the routes of all the years, by their address. */
export type RoutesFile = (Omit<Row, 'legs' | 'stops'> & {
  legs: (LegShape & {
    /** Only in a journey, with the days in which it is drawn, counted as `daysOf` does. */
    trip: (Span & { departed: HistoricalDate; arrived: HistoricalDate }) | null;
  })[];
  stops: (StopPlace & { date: HistoricalDate | null })[];
})[];

type Row = Years & {
  slug: string;
  name: string;
  kind: RouteKind;
  /** What it is inside its class, in Spanish. */
  subtype: string | null;
  /** The other classes that it also belongs to. */
  otherKinds: RouteKind[];
  /** Whether it advances, like a voyage, instead of being in use for some years. */
  journey: boolean;
  /** Of the dates of its legs and its stops. */
  calendar: Calendar;
  description: string | null;
  /** The address of the larger one. */
  parent: string | null;
  war: { slug: string; name: string } | null;
  /** Why the people of a migration left. */
  causes: MigrationCause[];
  goods: {
    name: string;
    /** From where the route starts to where it ends, or the other way. */
    direction: LegShape['direction'];
    /** Its place in `legs`, if it only went along one. */
    leg: number | null;
  }[];
  figures: (Years & { quantity: number; unit: string; source: LegShape['source'] })[];
  legs: (LegShape & { departed: string | null; arrived: string | null })[];
  /** Who had it, made it or suffered it. The ones that are not a state have no address. */
  states: (Years & {
    slug: string | null;
    name: string;
    role: 'controlled' | 'built' | 'promoted' | 'travelled' | 'suffered' | null;
  })[];
  stops: (StopPlace & { dated: string | null })[];
  source: string;
  reference: string | null;
};
type LegShape = Years & {
  /** Longitude and latitude of each point, in degrees. */
  line: [number, number][];
  medium: 'land' | 'sea' | 'river' | 'rail';
  certainty: 'known' | 'approximate' | 'supposed';
  /** As its line goes, or the other way. */
  direction: 'forward' | 'backward' | 'both' | 'none';
  /** From 1 to 3. */
  importance: number;
  branch: string | null;
  stage: string | null;
  /** Its own, or nothing for the one of the route. */
  source: { title: string; url: string | null; locator: string } | null;
};
interface StopPlace {
  role: 'origin' | 'stop' | 'destination';
  /** Of its city or its site, if it is one of the map. */
  slug: string | null;
  isSite: boolean;
  name: string;
  point: [number, number];
}
interface Years {
  from: number;
  to: number;
}

/** In degrees: less than a pixel at the closest zoom. */
const TOLERANCE = 0.003;

export async function buildRoutes(database: Database): Promise<RoutesFile> {
  const { rows } = await sql<Row>`
    SELECT r.slug, name_es AS name, kind, subtype_name AS subtype, other_kinds AS "otherKinds",
      journey, calendar, description, causes,
      (SELECT slug FROM route larger WHERE larger.id = r.parent_id) AS parent,
      (
        SELECT json_build_object('slug', war.slug, 'name', war.name_es) FROM war
        WHERE war.id = r.war_id
      ) AS war,
      extract(year FROM lower(r.valid))::int AS "from",
      extract(year FROM upper(r.valid) - 1)::int AS "to",
      (
        SELECT coalesce(json_agg(json_build_object(
          'line', ST_AsGeoJSON(ST_Simplify(geom, ${TOLERANCE}, true), 4)::json -> 'coordinates',
          'medium', medium, 'certainty', certainty, 'direction', direction, 'importance', importance,
          'branch', branch, 'stage', stage, 'departed', departed, 'arrived', arrived,
          'source', CASE WHEN source_title IS NOT NULL THEN json_build_object(
            'title', source_title, 'url', source_url, 'locator', l.locator) END,
          'from', extract(year FROM lower(l.valid))::int,
          'to', extract(year FROM upper(l.valid) - 1)::int
        ) ORDER BY position), '[]')
        FROM route_leg l WHERE l.version_id = r.version_id
      ) AS legs,
      (
        SELECT coalesce(json_agg(json_build_object(
          'slug', e.slug, 'name', coalesce(p.name, name_of(e.id, 'es'), name_of(e.id, 'en')),
          'role', role,
          'from', extract(year FROM lower(p.valid))::int,
          'to', extract(year FROM upper(p.valid) - 1)::int
        ) ORDER BY position), '[]')
        FROM route_state p LEFT JOIN entity e ON e.id = current_entity(p.entity_id)
        WHERE p.version_id = r.version_id AND (e.id IS NOT NULL OR p.name IS NOT NULL)
      ) AS states,
      (
        SELECT coalesce(json_agg(json_build_object(
          'role', role, 'slug', e.slug, 'isSite', coalesce(e.kind = 'site', false),
          'name', coalesce(o.name, name_of(e.id, 'es'), name_of(e.id, 'en'), e.slug),
          'point', ST_AsGeoJSON(place.location, 4)::json -> 'coordinates', 'dated', dated
        ) ORDER BY position), '[]')
        FROM route_stop o LEFT JOIN entity e ON e.id = current_entity(o.entity_id)
        CROSS JOIN LATERAL (SELECT coalesce(
          o.location, (SELECT location FROM city WHERE city.entity_id = e.id LIMIT 1)
        ) AS location) AS place
        -- One whose city has left the map is nowhere.
        WHERE o.version_id = r.version_id AND place.location IS NOT NULL
      ) AS stops,
      (
        SELECT coalesce(json_agg(json_build_object(
          'name', name, 'direction', direction,
          -- Some legs can be missing, after the end of the map.
          'leg', (
            SELECT CASE WHEN bool_or(l.position = g.leg)
              THEN count(*) FILTER (WHERE l.position < g.leg) END
            FROM route_leg l WHERE l.version_id = g.version_id
          )
        ) ORDER BY position), '[]')
        FROM route_good g WHERE g.version_id = r.version_id
      ) AS goods,
      (
        SELECT coalesce(json_agg(json_build_object(
          'quantity', quantity, 'unit', unit,
          'source', CASE WHEN source_title IS NOT NULL THEN json_build_object(
            'title', source_title, 'url', source_url, 'locator', f.locator) END,
          'from', extract(year FROM lower(f.valid))::int,
          'to', extract(year FROM upper(f.valid) - 1)::int
        ) ORDER BY position), '[]')
        FROM route_figure f WHERE f.version_id = r.version_id
      ) AS figures,
      s.title AS source, nullif(s.url, '') AS reference
    FROM route r
    JOIN citation c ON c.route_version_id = r.version_id JOIN source s ON s.id = c.source_id
    ORDER BY r.slug
  `.execute(database);
  return rows.map((row) => {
    const route = withYears(row);
    const read = (text: string) => fromEdtf(text, route.calendar).first;
    return {
      ...route,
      legs: addTrips(route),
      states: row.states.map(withYears),
      figures: row.figures.map(withYears),
      stops: row.stops.map(({ dated, ...stop }) => ({ ...stop, date: dated ? read(dated) : null })),
    };
  });
}

function addTrips({ from, to, calendar, legs }: Row): RoutesFile[number]['legs'] {
  const whole = (year: number) => ({ year, month: null, day: null });
  const read = (text: string | null, year: number) =>
    text ? fromEdtf(text, calendar).first : whole(year);
  const own = legs.map(({ departed, arrived, ...leg }) => {
    const shape = withYears(leg);
    const trip = departed
      ? { departed: read(departed, shape.from), arrived: read(arrived, shape.to) }
      : null;
    return { ...shape, trip };
  });
  const trips = own.flatMap(({ branch, trip }) => (trip ? [{ branch, ...trip }] : []));
  // The map ends before some of them do.
  const last = Math.max(to, ...trips.map(({ arrived }) => arrived.year));
  const spans = scheduleLegs(
    { first: whole(from), last: whole(last), approximate: false, calendar },
    trips,
  );
  let next = 0;
  return own.map(({ trip, ...leg }) => ({
    ...leg,
    trip: trip && { ...trip, ...(spans[next++] as Span) },
  }));
}

const withYears = <Row extends Years>(row: Row): Row => ({
  ...row,
  from: fromPostgresYear(row.from),
  to: fromPostgresYear(row.to),
});
