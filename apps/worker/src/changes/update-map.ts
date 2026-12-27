import type { Database } from '@histograph/db';
import { fromPostgresYear } from '@histograph/domain';
import { sql } from 'kysely';
import type { Period } from '../tiles/epochs.ts';
import { type PublishSummary, updateTiles } from '../tiles/publish.ts';
import type { Storage } from '../tiles/storage.ts';
import { applyChanges } from './apply.ts';

/** Any number, as long as nothing else in the project uses it. */
const LOCK = 7_104_001;

/** An import and the changes cannot touch the tables of the map at the same time. */
export async function withMapLock<T>(database: Database, action: () => Promise<T>): Promise<T> {
  return database.connection().execute(async (connection) => {
    await sql`SELECT pg_advisory_lock(${LOCK})`.execute(connection);
    try {
      return await action();
    } finally {
      await sql`SELECT pg_advisory_unlock(${LOCK})`.execute(connection);
    }
  });
}

/** Fills the database, only the first time. If it fails halfway, the next attempt starts again. */
export async function importOnce(
  database: Database,
  importSources: () => Promise<void>,
): Promise<boolean> {
  const { rows } = await sql<{ done: boolean }>`
    SELECT imported_at IS NOT NULL AS done FROM map_update
  `.execute(database);
  if (rows[0]?.done) return false;
  await importSources();
  await sql`UPDATE map_update SET imported_at = now()`.execute(database);
  return true;
}

/** Whether something is published and not on the map, or the other way round. */
export async function needsUpdate(database: Database): Promise<boolean> {
  const { rows } = await sql<{ needed: boolean }>`
    SELECT imported_at IS NOT NULL AND (pending OR EXISTS (
      SELECT FROM change
      WHERE (status = 'published') <> (applied_at IS NOT NULL) AND problem IS NULL
    )) AS needed FROM map_update
  `.execute(database);
  return rows[0]?.needed ?? false;
}

/** Applies the changes, and publishes the map with them. Nothing if it has never been published. */
export async function updateMap(
  database: Database,
  storage: Storage,
): Promise<PublishSummary | undefined> {
  return withMapLock(database, async () => {
    await applyChanges(database);
    const { rows } = await sql<Period>`
      SELECT extract(year FROM lower(period))::int AS "from",
        extract(year FROM upper(period) - 1)::int AS "to"
      FROM map_update, LATERAL unnest(years) AS period
    `.execute(database);
    const changed = rows.map(({ from, to }) => ({
      from: fromPostgresYear(from),
      to: fromPostgresYear(to),
    }));
    // If it fails here, the years stay for the next attempt.
    const published = await updateTiles(database, storage, changed);
    await mapUpdated(database);
    return published;
  });
}

/** The files of the map have everything that its tables have. */
export async function mapUpdated(database: Database): Promise<void> {
  await sql`UPDATE map_update SET pending = false, years = '{}'`.execute(database);
}
