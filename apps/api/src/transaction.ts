import type { Database } from '@histograph/db';

/** Joins the transaction in progress, if there is one: they cannot be nested. */
export const inTransaction = <T>(
  database: Database,
  action: (transaction: Database) => Promise<T>,
): Promise<T> =>
  database.isTransaction ? action(database) : database.transaction().execute(action);
