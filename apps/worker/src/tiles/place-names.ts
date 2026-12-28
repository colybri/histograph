import type { Database } from '@histograph/db';
import { fromPostgresYear } from '@histograph/domain';
import { sql } from 'kysely';

/** All the names of places, or of peoples, of all the years. Each kind has its own file. */
export type PlaceNamesFile = {
  slug: string;
  name: string;
  /** Longitude and latitude, in degrees. */
  point: [number, number];
  from: number;
  to: number;
  /** The state that used it. */
  usedBy: Linked;
  /** The city or the region that it refers to, if it is known. */
  refersTo: (Linked & { kind: 'city' | 'region' }) | null;
  source: string;
  reference: string | null;
}[];

interface Linked {
  slug: string;
  name: string;
}

export async function buildPlaceNames(
  database: Database,
  kind: 'toponym' | 'ethnonym',
): Promise<PlaceNamesFile> {
  const { rows } = await sql<PlaceNamesFile[number]>`
    SELECT p.slug, name_es AS name,
      ARRAY[round(ST_X(location)::numeric, 4)::float8, round(ST_Y(location)::numeric, 4)::float8] AS point,
      extract(year FROM lower(p.valid))::int AS "from",
      extract(year FROM upper(p.valid) - 1)::int AS "to",
      json_build_object('slug', u.slug, 'name', ${nameOf(sql`u.id`)}) AS "usedBy",
      CASE WHEN r.id IS NOT NULL THEN
        json_build_object('slug', r.slug, 'name', ${nameOf(sql`r.id`)}, 'kind', r.kind)
      END AS "refersTo",
      s.title AS source, nullif(s.url, '') AS reference
    FROM place_name p
    JOIN entity u ON u.id = used_by_id
    LEFT JOIN entity r ON r.id = refers_to_id
    JOIN citation c ON c.place_name_version_id = p.version_id JOIN source s ON s.id = c.source_id
    WHERE p.kind = ${kind}
    ORDER BY p.slug
  `.execute(database);
  return rows.map((row) => ({
    ...row,
    from: fromPostgresYear(row.from),
    to: fromPostgresYear(row.to),
  }));
}

const nameOf = (entity: ReturnType<typeof sql>) =>
  sql`coalesce(name_of(${entity}, 'es'), name_of(${entity}, 'en'))`;
