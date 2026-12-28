import type { Database } from '@histograph/db';
import { fromPostgresYear } from '@histograph/domain';
import { sql } from 'kysely';

/** One row for each name that a city has had. Rows are lists, as in the index of an epoch. */
export type CityIndex = [
  slug: string,
  name: string,
  longitude: number,
  latitude: number,
  /** When it has this name. */
  from: number,
  to: number,
  prominence: number,
  /** The years in which it is a capital: from, to, from, to... */
  capital: number[],
][];

/** All the cities, or the sites, of all the years: together they weigh less than the tiles of one epoch. */
export async function buildCities(
  database: Database,
  kind: 'city' | 'site' = 'city',
): Promise<CityIndex> {
  const first = (range: ReturnType<typeof sql>) => sql`extract(year FROM lower(${range}))::int`;
  const last = (range: ReturnType<typeof sql>) => sql`extract(year FROM upper(${range}) - 1)::int`;
  const { rows } = await sql<{
    slug: string;
    name: string;
    longitude: number;
    latitude: number;
    from: number;
    to: number;
    prominence: number;
    capital: number[];
  }>`
    SELECT e.slug, n.name, ST_X(location) AS longitude, ST_Y(location) AS latitude, prominence,
      ${first(sql`n.valid * c.valid`)} AS "from", ${last(sql`n.valid * c.valid`)} AS "to",
      ARRAY(
        SELECT unnest(ARRAY[${first(sql`period`)}, ${last(sql`period`)}])
        FROM (
          SELECT unnest(range_agg(valid)) AS period FROM map_relation
          WHERE subject_id = e.id AND type = 'capital_of'
        ) AS periods ORDER BY 1
      ) AS capital
    FROM city c JOIN entity e ON e.id = c.entity_id
    JOIN entity_name n ON n.entity_id = e.id AND n.lang = 'es' AND n.valid && c.valid
    WHERE e.status = 'published' AND e.kind = ${kind}
    ORDER BY prominence DESC, e.slug, n.valid
  `.execute(database);
  return rows.map((row) => [
    row.slug,
    row.name,
    Number(row.longitude.toFixed(3)),
    Number(row.latitude.toFixed(3)),
    fromPostgresYear(row.from),
    fromPostgresYear(row.to),
    row.prominence,
    row.capital.map(fromPostgresYear),
  ]);
}
