import type { Database } from '@histograph/db';
import { type Calendar, type Dating, fromEdtf, type HistoricalDate } from '@histograph/domain';
import { sql } from 'kysely';

export type WarKind = 'war' | 'civil_war' | 'revolt' | 'other';

/** A conflict that lasts for a time. It is not an entity. */
export interface War extends Dating {
  id: string;
  slug: string;
  kind: WarKind;
  name: string;
  englishName: string | null;
  /** The larger one that it is part of. */
  parentSlug: string | null;
  parentName: string | null;
  /** In Spanish. */
  result: string | null;
}

export interface WarSide {
  /** The same one after someone edits the war. */
  id: string;
  /** In Spanish. */
  name: string;
  won: boolean;
  members: WarMember[];
}
export interface WarMember {
  /** In Spanish. */
  name: string;
  /** Its state or its region on the map, if it is one. */
  slug: string | null;
  /** Nothing if it was there from the start, or until the end. */
  joined: HistoricalDate | null;
  withdrew: HistoricalDate | null;
}

const select = sql`
  SELECT v.version_id AS id, v.slug, v.kind, v.name_es AS name, v.name_en AS "englishName", v.dated,
    v.calendar, v.result, p.slug AS "parentSlug", p.name_es AS "parentName"
  FROM war v LEFT JOIN war p ON p.id = v.parent_id
`;
type Row = Omit<War, keyof Dating> & { dated: string; calendar: Calendar };
const toWar = ({ dated, calendar, ...row }: Row): War => ({ ...row, ...fromEdtf(dated, calendar) });

export async function listWars(database: Database): Promise<War[]> {
  const { rows } = await sql<Row>`${select} ORDER BY v.name_es, v.slug`.execute(database);
  return rows.map(toWar);
}

export async function findWar(database: Database, slug: string): Promise<War | null> {
  const { rows } = await sql<Row>`${select} WHERE v.slug = ${slug}`.execute(database);
  return rows[0] ? toWar(rows[0]) : null;
}

type MemberRow = Omit<WarMember, 'joined' | 'withdrew'> & {
  joined: string | null;
  withdrew: string | null;
};
/** Of a version of a war, or of a change of it. */
export async function sidesOf(
  database: Database,
  of: 'war' | 'change_war',
  id: string,
): Promise<WarSide[]> {
  const owner = sql.ref(of === 'war' ? 'version_id' : 'change_id');
  const { rows } = await sql<{ id: string; name: string; won: boolean; members: MemberRow[] }>`
    SELECT s.side_id AS id, s.name, s.won, (
      SELECT coalesce(json_agg(json_build_object(
        'name', m.name, 'joined', joined, 'withdrew', withdrew,
        'slug', (SELECT slug FROM entity WHERE id = current_entity(m.entity_id))
      ) ORDER BY m.position), '[]')
      FROM ${sql.table(`${of}_member`)} m WHERE ${owner} = ${id} AND side = s.position
    ) AS members
    FROM ${sql.table(`${of}_side`)} s WHERE ${owner} = ${id} ORDER BY s.position
  `.execute(database);
  // The calendar does not change what is written.
  const read = (text: string | null) => (text === null ? null : fromEdtf(text, 'julian').first);
  return rows.map(({ members, ...side }) => ({
    ...side,
    members: members.map(({ joined, withdrew, ...member }) => ({
      ...{ ...member, joined: read(joined), withdrew: read(withdrew) },
    })),
  }));
}
