import type { Database, Schema } from '@histograph/db';
import { toPostgresDate } from '@histograph/domain';
import { sql, type Transaction } from 'kysely';
import { type Source, saveSource } from './source.ts';

/** Before it, few borders were surveyed, and one that matches the current one can do so by chance. */
const FIRST_YEAR = 1800;
/** In degrees, some 13 km: what the main source smooths its borders, and half as much again. */
const TOLERANCE = 0.12;
/** In degrees. Closer to the water than this, a border can be the shore, which says nothing. */
const SHORE = 0.2;
/** The part of its land borders that has to match. */
const MIN_MATCH = 0.7;

export interface PrecisionFiles {
  /** The land borders of today. */
  borders: Buffer;
  /** Seas and lakes. */
  water: Buffer[];
}

/**
 * The main source does not say how exact its borders are. The ones that match the international
 * borders of today are marked as moderate, with a citation, and the rest stay approximate.
 * It returns how many matched. Islands have no land borders to compare.
 */
export async function checkPrecision(
  database: Database,
  source: Source,
  { borders, water }: PrecisionFiles,
): Promise<number> {
  return database.transaction().execute(async (tx) => {
    const sourceId = await saveSource(tx, source);
    await stage(tx, 'border_today', [borders]);
    await stage(tx, 'water_today', water);
    // Most borders stay the same from one version to the next, so each point is only looked at once.
    await sql`
      CREATE TEMP TABLE border_point ON COMMIT DROP AS
      SELECT id, (ST_DumpPoints(ST_Segmentize(ST_Simplify(geom, 0.01), 0.25))).geom AS point
      FROM territory_version WHERE valid && daterange(${toPostgresDate(FIRST_YEAR)}, NULL)
    `.execute(tx);
    await sql`
      CREATE TEMP TABLE compared ON COMMIT DROP AS
      SELECT point, EXISTS (
        SELECT FROM border_today b WHERE ST_DWithin(b.geom, point, ${TOLERANCE})
      ) AS matches
      FROM (SELECT DISTINCT point FROM border_point) AS p
      WHERE NOT EXISTS (SELECT FROM water_today w WHERE ST_DWithin(w.geom, point, ${SHORE}))
    `.execute(tx);
    await sql`ANALYZE border_point, compared`.execute(tx);
    const { rows } = await sql<{ id: string }>`
      WITH matched AS (
        SELECT id, avg(matches::int) AS share FROM border_point JOIN compared USING (point)
        GROUP BY id HAVING avg(matches::int) >= ${MIN_MATCH}
      ), updated AS (
        UPDATE territory_version t SET border_precision = 'moderate'
        FROM matched WHERE t.id = matched.id
        RETURNING t.id, share
      )
      INSERT INTO citation (source_id, territory_version_id, locator)
      SELECT ${sourceId}, id, 'Admin 0 boundary lines, ' || round(share * 100) || ' %' FROM updated
      RETURNING territory_version_id AS id
    `.execute(tx);
    return rows.length;
  });
}

async function stage(tx: Transaction<Schema>, table: string, files: Buffer[]): Promise<void> {
  const shapes = files.flatMap((file) => {
    const { features } = JSON.parse(file.toString()) as { features: { geometry: unknown }[] };
    return features.flatMap(({ geometry }) => (geometry ? [JSON.stringify(geometry)] : []));
  });
  await sql`
    CREATE TEMP TABLE ${sql.table(table)} ON COMMIT DROP AS
    SELECT ST_Subdivide(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(shape), 4326)), 64) AS geom
    FROM unnest(${shapes}::text[]) AS shape
  `.execute(tx);
  await sql`CREATE INDEX ON ${sql.table(table)} USING gist (geom)`.execute(tx);
  await sql`ANALYZE ${sql.table(table)}`.execute(tx);
}
