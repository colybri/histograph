import { readdir, readFile } from 'node:fs/promises';
import { sql } from 'kysely';
import { type Migration, type MigrationProvider, Migrator } from 'kysely/migration';
import type { Database } from './database.ts';

const folder = new URL('../migrations/', import.meta.url);

const provider: MigrationProvider = {
  async getMigrations() {
    const files = (await readdir(folder)).filter((file) => file.endsWith('.sql'));
    const entries = files.map(async (file): Promise<[string, Migration]> => {
      const script = await readFile(new URL(file, folder), 'utf8');
      return [
        file.replace(/\.sql$/, ''),
        { up: async (database) => void (await sql.raw(script).execute(database)) },
      ];
    });
    return Object.fromEntries(await Promise.all(entries));
  },
};

/**
 * Applies the pending migrations in one transaction and returns their names.
 * There is no way down: a mistake is corrected with another migration.
 */
export async function migrate(database: Database): Promise<string[]> {
  const { error, results = [] } = await new Migrator({ db: database, provider }).migrateToLatest();
  if (error) {
    const failed = results.find(({ status }) => status === 'Error');
    throw new Error(`Migration failed: ${failed?.migrationName ?? 'none was run'}`, {
      cause: error,
    });
  }
  return results.map(({ migrationName }) => migrationName);
}
