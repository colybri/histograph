import type { Database } from '@histograph/db';
import { sql } from 'kysely';
import { type Source, saveSource } from './source.ts';

export interface SpanishNames {
  source: Source;
  /** From the English name to the Spanish one, as Wikidata gives it. */
  wikidata: Record<string, string>;
  /** Written by this project, where Wikidata has none or its label does not fit a map. */
  project: Record<string, string>;
}

/** Replaces the Spanish names. Returns the English ones that have no translation. */
export async function importSpanishNames(
  database: Database,
  { source, wikidata, project }: SpanishNames,
): Promise<string[]> {
  const names = Object.entries({ ...wikidata, ...project });
  return database.transaction().execute(async (tx) => {
    await saveSource(tx, source);
    await sql`
      DELETE FROM entity_name es USING entity_name en
      WHERE es.lang = 'es' AND en.lang = 'en' AND en.entity_id = es.entity_id
    `.execute(tx);
    await sql`
      INSERT INTO entity_name (entity_id, lang, name, valid)
      SELECT en.entity_id, 'es', n.spanish, en.valid
      FROM entity_name en
      JOIN unnest(${names.map(([english]) => english)}::text[], ${names.map(([, spanish]) => spanish)}::text[])
        AS n (english, spanish) ON n.english = en.name
      WHERE en.lang = 'en'
    `.execute(tx);
    const { rows } = await sql<{ name: string }>`
      SELECT DISTINCT name FROM entity_name en
      WHERE lang = 'en' AND NOT EXISTS (
        SELECT FROM entity_name es WHERE es.lang = 'es' AND es.entity_id = en.entity_id
      ) ORDER BY name
    `.execute(tx);
    return rows.map(({ name }) => name);
  });
}
