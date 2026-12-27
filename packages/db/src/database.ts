import { Kysely, PostgresDialect, sql } from 'kysely';
import pg from 'pg';

/** The tables arrive with the first migration. */
export type Schema = Record<never, never>;
export type Database = Kysely<Schema>;

/** Connects on the first query, so creating it never fails. */
export function createDatabase(connectionString: string): Database {
  const pool = new pg.Pool({ connectionString, connectionTimeoutMillis: 3000 });
  // Without a listener, losing an idle connection would stop the process.
  pool.on('error', (error) => console.error('Idle database connection lost', error));
  return new Kysely<Schema>({ dialect: new PostgresDialect({ pool }) });
}

/** Fails if the database does not answer or lacks PostGIS. */
export async function checkDatabase(database: Database): Promise<void> {
  await sql`SELECT postgis_lib_version()`.execute(database);
}
