import type { Database } from '@histograph/db';
import { createAuth } from '../src/auth.ts';

export const PANEL = 'https://admin.example.org';

export const testAuth = (database: Database) =>
  createAuth({ database, panelUrl: PANEL, secret: 'only-for-the-tests-0123456789abcdef' });
