import type { Database } from '@histograph/db';
import { type RawBuilder, sql } from 'kysely';
import type { MultiPolygon } from './borders.ts';
import { type Period, toPeriod, years } from './period.ts';

/** Land that several parties claim. It is not an entity: it only has a shape, years and parties. */
export interface Dispute extends Period {
  id: string;
  slug: string;
  name: string;
  englishName: string;
}

export interface DisputeParty extends Period {
  role: 'controls' | 'claims';
  /** In Spanish. */
  name: string;
  /** Its state on the map, if it is one. */
  slug: string | null;
}

const select = sql`
  SELECT version_id AS id, slug, name_es AS name, name_en AS "englishName", ${years(sql`valid`)}
  FROM dispute
`;

export async function listDisputes(database: Database): Promise<Dispute[]> {
  const { rows } = await sql<Dispute>`${select} ORDER BY name_es, slug`.execute(database);
  return rows.map(toPeriod);
}

export async function findDispute(database: Database, slug: string): Promise<Dispute | null> {
  const { rows } = await sql<Dispute>`${select} WHERE slug = ${slug}`.execute(database);
  return rows[0] ? toPeriod(rows[0]) : null;
}

export const bordersOfDispute = (database: Database, version: string) =>
  borders(database, sql`dispute_version WHERE id = ${version}`);
export const bordersOfDisputeChange = (database: Database, change: string) =>
  borders(database, sql`change_dispute WHERE change_id = ${change}`);

async function borders(database: Database, from: RawBuilder<unknown>): Promise<MultiPolygon> {
  const { rows } = await sql<{ borders: string }>`
    SELECT ST_AsGeoJSON(geom, 5) AS borders FROM ${from}
  `.execute(database);
  return JSON.parse(rows[0]?.borders ?? 'null');
}

export const partiesOfDispute = (database: Database, version: string) =>
  parties(database, sql`p.valid`, sql`dispute_party p WHERE version_id = ${version}`);
export const partiesOfDisputeChange = (database: Database, change: string) =>
  parties(
    database,
    sql`coalesce(p.valid, d.valid)`,
    sql`change_dispute_party p JOIN change_dispute d USING (change_id) WHERE change_id = ${change}`,
  );

async function parties(
  database: Database,
  valid: RawBuilder<unknown>,
  from: RawBuilder<unknown>,
): Promise<DisputeParty[]> {
  const { rows } = await sql<DisputeParty>`
    SELECT role, p.name, (SELECT slug FROM entity WHERE id = current_entity(p.entity_id)) AS slug, ${years(valid)}
    FROM ${from} ORDER BY position
  `.execute(database);
  return rows.map(toPeriod);
}
