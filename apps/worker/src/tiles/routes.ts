import type { Database, RouteKind } from '@histograph/db';
import { fromPostgresYear } from '@histograph/domain';
import { sql } from 'kysely';

/** All the routes of all the years, by their address. */
export type RoutesFile = (Years & {
  slug: string;
  name: string;
  kind: RouteKind;
  /** What it is inside its class, in Spanish. */
  subtype: string | null;
  /** The other classes that it also belongs to. */
  otherKinds: RouteKind[];
  description: string | null;
  /** The main thing that was taken along it. */
  resource: string | null;
  /** Longitude and latitude of each point, in degrees. */
  legs: (Years & {
    line: [number, number][];
    medium: 'land' | 'sea' | 'river' | 'rail';
    certainty: 'known' | 'approximate' | 'supposed';
    /** As its line goes, or the other way. */
    direction: 'forward' | 'backward' | 'both' | 'none';
    /** From 1 to 3. */
    importance: number;
  })[];
  /** The ones that it belonged to, or that used it. */
  states: (Years & { slug: string; name: string })[];
  source: string;
  reference: string | null;
})[];

interface Years {
  from: number;
  to: number;
}

/** In degrees: less than a pixel at the closest zoom. */
const TOLERANCE = 0.003;

export async function buildRoutes(database: Database): Promise<RoutesFile> {
  const { rows } = await sql<RoutesFile[number]>`
    SELECT r.slug, name_es AS name, kind, subtype_name AS subtype, other_kinds AS "otherKinds",
      description, resource,
      extract(year FROM lower(r.valid))::int AS "from",
      extract(year FROM upper(r.valid) - 1)::int AS "to",
      (
        SELECT coalesce(json_agg(json_build_object(
          'line', ST_AsGeoJSON(ST_Simplify(geom, ${TOLERANCE}, true), 4)::json -> 'coordinates',
          'medium', medium, 'certainty', certainty, 'direction', direction, 'importance', importance,
          'from', extract(year FROM lower(l.valid))::int,
          'to', extract(year FROM upper(l.valid) - 1)::int
        ) ORDER BY position), '[]')
        FROM route_leg l WHERE l.version_id = r.version_id
      ) AS legs,
      (
        SELECT coalesce(json_agg(json_build_object(
          'slug', e.slug, 'name', coalesce(name_of(e.id, 'es'), name_of(e.id, 'en')),
          'from', extract(year FROM lower(p.valid))::int,
          'to', extract(year FROM upper(p.valid) - 1)::int
        ) ORDER BY position), '[]')
        FROM route_state p JOIN entity e ON e.id = current_entity(p.entity_id)
        WHERE p.version_id = r.version_id
      ) AS states,
      s.title AS source, nullif(s.url, '') AS reference
    FROM route r
    JOIN citation c ON c.route_version_id = r.version_id JOIN source s ON s.id = c.source_id
    ORDER BY r.slug
  `.execute(database);
  return rows.map((row) => ({
    ...withYears(row),
    legs: row.legs.map(withYears),
    states: row.states.map(withYears),
  }));
}

const withYears = <Row extends Years>(row: Row): Row => ({
  ...row,
  from: fromPostgresYear(row.from),
  to: fromPostgresYear(row.to),
});
