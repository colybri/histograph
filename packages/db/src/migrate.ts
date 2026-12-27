import { createDatabase } from './database.ts';
import { migrate } from './migrations.ts';

const { DATABASE_URL } = process.env;
if (!DATABASE_URL) throw new Error('DATABASE_URL is required');

const database = createDatabase(DATABASE_URL);
try {
  const applied = await migrate(database);
  console.log(applied.length ? `Applied: ${applied.join(', ')}` : 'Nothing to migrate');
} finally {
  await database.destroy();
}
