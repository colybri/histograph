import { createHash } from 'node:crypto';
import type { Database } from '@histograph/db';

export interface Source {
  code: string;
  title: string;
  version: string;
  url: string;
  license: string;
  attribution: string;
}

/** The same key always gives the same id, so importing again does not change any address. */
export function stableId(namespace: string, key: string): string {
  const hash = createHash('sha256').update(`${namespace}\0${key}`).digest().subarray(0, 16);
  // Version 8 of UUID: the content is up to the application.
  hash[6] = ((hash[6] ?? 0) & 0x0f) | 0x80;
  hash[8] = ((hash[8] ?? 0) & 0x3f) | 0x80;
  return hash.toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}

export async function saveSource(database: Database, source: Source): Promise<string> {
  const id = stableId('source', source.code);
  const { code: _, ...changes } = source;
  await database
    .insertInto('source')
    .values({ id, ...source })
    .onConflict((conflict) => conflict.column('id').doUpdateSet(changes))
    .execute();
  return id;
}
