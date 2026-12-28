import type { Database } from '@histograph/db';
import { sql } from 'kysely';
import { type Period, toPeriod, years } from './period.ts';

/** How a place or a people was called. It is not an entity: it only has a point and some years. */
export interface PlaceName extends Period {
  slug: string;
  kind: 'toponym' | 'ethnonym';
  name: string;
  englishName: string | null;
  longitude: number;
  latitude: number;
  /** The state that used it. */
  usedBySlug: string;
  usedByName: string;
  /** The city or the region that it refers to, if it is known. */
  refersToSlug: string | null;
  refersToName: string | null;
}

const select = sql`
  SELECT p.slug, p.kind, name_es AS name, name_en AS "englishName", ${years(sql`valid`)},
    ST_X(location) AS longitude, ST_Y(location) AS latitude,
    u.slug AS "usedBySlug", coalesce(name_of(u.id, 'es'), name_of(u.id, 'en'), u.slug) AS "usedByName",
    r.slug AS "refersToSlug", coalesce(name_of(r.id, 'es'), name_of(r.id, 'en'), r.slug) AS "refersToName"
  FROM place_name p JOIN entity u ON u.id = used_by_id LEFT JOIN entity r ON r.id = refers_to_id
`;

export async function listPlaceNames(database: Database): Promise<PlaceName[]> {
  const { rows } = await sql<PlaceName>`${select} ORDER BY name_es, p.slug`.execute(database);
  return rows.map(toPeriod);
}

export async function findPlaceName(database: Database, slug: string): Promise<PlaceName | null> {
  const { rows } = await sql<PlaceName>`${select} WHERE p.slug = ${slug}`.execute(database);
  return rows[0] ? toPeriod(rows[0]) : null;
}
