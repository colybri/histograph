import type { Database } from '@histograph/db';
import { FIRST_YEAR, hasRole, toPostgresRange } from '@histograph/domain';
import { sql } from 'kysely';
import type { Viewer } from './auth.ts';
import { type MultiPolygon, readMultiPolygon } from './borders.ts';
import { type Period, toPeriod, years } from './entities.ts';
import { badInput, FORBIDDEN, fail } from './errors.ts';
import { isId } from './members.ts';

/** In those years, a state had these borders. */
export interface StateChange extends Period {
  id: string;
  status: 'draft' | 'review' | 'published' | 'rejected';
  authorId: string;
  authorName: string;
  updatedAt: Date;
  /** Nothing for a state that is not on the map yet. */
  slug: string | null;
  name: string;
  englishName: string | null;
  wikidataId: string | null;
  borderPrecision: 'approximate' | 'moderate' | 'legal';
  areaKm2: number;
  sourceTitle: string;
  sourceUrl: string | null;
  locator: string;
  note: string;
}

export interface StateChangeInput extends Period {
  slug?: string | null | undefined;
  newState?:
    | { name: string; englishName: string; wikidataId?: string | null | undefined }
    | null
    | undefined;
  borderPrecision: StateChange['borderPrecision'];
  borders?: unknown;
  source: { title: string; url?: string | null | undefined; locator: string };
  note?: string | null | undefined;
}

const select = sql`
  SELECT c.id, c.status, c.author_id AS "authorId", m.name AS "authorName",
    c.updated_at AS "updatedAt", e.slug,
    coalesce(c.new_name_es, (
      SELECT name FROM entity_name n WHERE n.entity_id = e.id AND lang IN ('es', 'en')
      ORDER BY lang DESC, valid DESC LIMIT 1
    ), e.slug, '') AS name,
    c.new_name_en AS "englishName", c.new_wikidata_id AS "wikidataId",
    t.border_precision AS "borderPrecision", t.area_km2 AS "areaKm2", ${years(sql`t.valid`)},
    c.source_title AS "sourceTitle", c.source_url AS "sourceUrl", c.locator, c.note
  FROM change c
  JOIN change_territory t ON t.change_id = c.id
  JOIN member m ON m.id = c.author_id
  LEFT JOIN entity e ON e.id = c.entity_id
`;

/** The last ones that someone touched go first. */
export async function listChanges(database: Database, first: number): Promise<StateChange[]> {
  const { rows } = await sql<StateChange>`
    ${select} ORDER BY c.updated_at DESC, c.id LIMIT ${first}
  `.execute(database);
  return rows.map(toPeriod);
}

export async function findChange(database: Database, id: string): Promise<StateChange | null> {
  if (!isId(id)) return null;
  const { rows } = await sql<StateChange>`${select} WHERE c.id = ${id}`.execute(database);
  return rows[0] ? toPeriod(rows[0]) : null;
}

export async function bordersOfChange(database: Database, id: string): Promise<MultiPolygon> {
  const { rows } = await sql<{ borders: string }>`
    SELECT ST_AsGeoJSON(geom, 5) AS borders FROM change_territory WHERE change_id = ${id}
  `.execute(database);
  return JSON.parse(rows[0]?.borders ?? 'null');
}

/** Editors keep to their own drafts, and administrators can also touch the ones of others. */
export const canEdit = (viewer: Viewer | null, change: StateChange): boolean =>
  viewer !== null &&
  change.status === 'draft' &&
  hasRole(viewer.role, viewer.id === change.authorId ? 'editor' : 'admin');

async function requireDraft(database: Database, viewer: Viewer, id: string): Promise<void> {
  const change = await findChange(database, id);
  if (!change) throw badInput('There is no such change');
  if (!canEdit(viewer, change)) throw fail(FORBIDDEN, 'This change is not yours, or not a draft');
}

/** Creates a draft, or replaces the content of one. */
export async function saveChange(
  database: Database,
  viewer: Viewer,
  id: string | null,
  input: StateChangeInput,
): Promise<StateChange> {
  if (id) await requireDraft(database, viewer, id);
  const values = {
    ...(await readState(database, input)),
    source_title: text('source.title', input.source.title, 1, 300),
    source_url: readUrl(input.source.url),
    locator: text('source.locator', input.source.locator, 0, 300),
    note: text('note', input.note ?? '', 0, 2000),
  };
  const { from, to } = input;
  const lastYear = new Date().getUTCFullYear();
  if (from < FIRST_YEAR || to > lastYear || to < from) {
    throw badInput(`The years go from ${FIRST_YEAR} to ${lastYear}, in order`);
  }
  const borders = JSON.stringify(readMultiPolygon(input.borders));

  const saved = await database.transaction().execute(async (transaction) => {
    // The status is checked again, because someone could have sent it to review meanwhile.
    const row = id
      ? await transaction
          .updateTable('change')
          .set({ ...values, updated_at: new Date() })
          .where('id', '=', id)
          .where('status', '=', 'draft')
          .returning('id')
          .executeTakeFirst()
      : await transaction
          .insertInto('change')
          .values({ ...values, author_id: viewer.id })
          .returning('id')
          .executeTakeFirst();
    if (!row) throw fail(FORBIDDEN, 'This change is no longer a draft');
    const { numAffectedRows } = await sql`
      INSERT INTO change_territory (change_id, valid, geom, border_precision)
      SELECT ${row.id}, ${toPostgresRange(from, to)}::daterange, geom, ${input.borderPrecision}
      FROM (
        SELECT ST_Multi(ST_CollectionExtract(
          ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(${borders}), 4326)), 3
        )) AS geom
      ) AS repaired
      WHERE NOT ST_IsEmpty(geom)
      ON CONFLICT (change_id) DO UPDATE SET
        valid = excluded.valid, geom = excluded.geom, border_precision = excluded.border_precision
    `.execute(transaction);
    if (!numAffectedRows) throw badInput('The borders do not surround any land');
    return row.id;
  });
  const change = await findChange(database, saved);
  if (!change) throw new Error(`The change ${saved} has disappeared`);
  return change;
}

export async function deleteChange(
  database: Database,
  viewer: Viewer,
  id: string,
): Promise<string> {
  await requireDraft(database, viewer, id);
  await database.deleteFrom('change').where('id', '=', id).where('status', '=', 'draft').execute();
  return id;
}

async function readState(database: Database, { slug, newState }: StateChangeInput) {
  if (Boolean(slug) === Boolean(newState)) {
    throw badInput('A change needs either "slug" or "newState"');
  }
  if (newState) {
    const wikidataId = newState.wikidataId?.trim() || null;
    if (wikidataId && !/^Q[1-9]\d*$/.test(wikidataId)) {
      throw badInput('"wikidataId" looks like Q2277');
    }
    return {
      entity_id: null,
      new_name_es: text('newState.name', newState.name, 1, 200),
      new_name_en: text('newState.englishName', newState.englishName, 1, 200),
      new_wikidata_id: wikidataId,
    };
  }
  const state = await database
    .selectFrom('entity')
    .select('id')
    .where('slug', '=', slug ?? '')
    .where('kind', '=', 'polity')
    .where('status', '=', 'published')
    .executeTakeFirst();
  if (!state) throw badInput(`There is no state "${slug}"`);
  return { entity_id: state.id, new_name_es: null, new_name_en: null, new_wikidata_id: null };
}

function text(name: string, value: string, min: number, max: number): string {
  const trimmed = value.trim();
  if (trimmed.length < min || trimmed.length > max) {
    throw badInput(`"${name}" needs from ${min} to ${max} characters`);
  }
  return trimmed;
}

function readUrl(value: string | null | undefined): string | null {
  const url = value?.trim();
  if (!url) return null;
  if (url.length > 2000 || !URL.canParse(url) || !/^https?:$/.test(new URL(url).protocol)) {
    throw badInput('"source.url" is not a web address');
  }
  return new URL(url).href;
}
