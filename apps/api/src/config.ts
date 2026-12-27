import { createDatabase } from '@histograph/db';
import { createAuth } from './auth.ts';

const required = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
};

/** What the server and the commands need, from the environment. */
export function connect() {
  const database = createDatabase(required('DATABASE_URL'));
  const auth = createAuth({
    database,
    secret: required('AUTH_SECRET'),
    panelUrl: required('PANEL_URL'),
  });
  return { database, auth };
}
