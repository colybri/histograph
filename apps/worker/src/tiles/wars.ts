import type { Database } from '@histograph/db';
import { type Calendar, type Dating, fromEdtf, type HistoricalDate } from '@histograph/domain';
import { sql } from 'kysely';

interface Member {
  name: string;
  /** Its address on the map, or null if it is not a state or a region there. */
  state: string | null;
  /** Null if it was there from the start, or until the end. */
  joined: HistoricalDate | null;
  withdrew: HistoricalDate | null;
  /** The years that it was in. */
  from: number;
  to: number;
}

/** All the wars of all the years, in the order in which they started. */
export type WarsFile = (Dating & {
  slug: string;
  name: string;
  kind: 'war' | 'civil_war' | 'revolt' | 'other';
  /** The years of its dates, as its source gives them. */
  from: number;
  to: number;
  /** The address of the larger one that it is part of. */
  parent: string | null;
  result: string | null;
  sides: { name: string; won: boolean; members: Member[] }[];
  source: string;
  reference: string | null;
})[];

type MemberRow = Pick<Member, 'name' | 'state'> & {
  joined: string | null;
  withdrew: string | null;
};
type Row = Omit<WarsFile[number], keyof Dating | 'from' | 'to' | 'sides'> & {
  dated: string;
  calendar: Calendar;
  sides: { name: string; won: boolean; members: MemberRow[] }[];
};

export async function buildWars(database: Database): Promise<WarsFile> {
  const { rows } = await sql<Row>`
    SELECT v.slug, v.name_es AS name, v.kind, v.dated, v.calendar, p.slug AS parent, v.result,
      (
        SELECT coalesce(json_agg(json_build_object('name', side.name, 'won', won, 'members', (
          SELECT coalesce(json_agg(json_build_object(
            'name', m.name, 'state', e.slug, 'joined', joined, 'withdrew', withdrew
          ) ORDER BY m.position), '[]')
          FROM war_member m LEFT JOIN entity e ON e.id = current_entity(m.entity_id)
          WHERE m.version_id = side.version_id AND m.side = side.position
        )) ORDER BY side.position), '[]')
        FROM war_side side WHERE side.version_id = v.version_id
      ) AS sides,
      s.title AS source, nullif(s.url, '') AS reference
    FROM war v
    LEFT JOIN war p ON p.id = v.parent_id
    JOIN citation c ON c.war_version_id = v.version_id JOIN source s ON s.id = c.source_id
    ORDER BY v.valid, v.slug
  `.execute(database);
  return rows.map(({ dated, calendar, sides, ...row }) => {
    const dating = fromEdtf(dated, calendar);
    const [from, to] = [dating.first.year, dating.last.year];
    const read = (text: string | null) => (text === null ? null : fromEdtf(text, calendar).first);
    const toMember = ({ name, state, ...member }: MemberRow): Member => {
      const [joined, withdrew] = [read(member.joined), read(member.withdrew)];
      return {
        ...{ name, state, joined, withdrew },
        ...{ from: joined?.year ?? from, to: withdrew?.year ?? to },
      };
    };
    return {
      ...{ ...row, ...dating, from, to },
      sides: sides.map((side) => ({ ...side, members: side.members.map(toMember) })),
    };
  });
}
