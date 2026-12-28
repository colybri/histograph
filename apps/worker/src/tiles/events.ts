import type { Database } from '@histograph/db';
import { type Calendar, type Dating, fromEdtf } from '@histograph/domain';
import { sql } from 'kysely';

/** All the events of all the years, in the order in which they happened. */
export type EventsFile = (Dating & {
  slug: string;
  name: string;
  kind: 'battle' | 'siege' | 'treaty' | 'other';
  /** Longitude and latitude, in degrees. */
  point: [number, number];
  /** The years of its dates, as its source gives them. */
  from: number;
  to: number;
  /** The city where it happened, if it is on the map. */
  place: { slug: string; name: string } | null;
  result: string | null;
  parties: {
    role: 'attacker' | 'defender' | 'signatory' | 'mediator' | 'other';
    name: string;
    /** Its address on the map, or null if it is not a state or a region there. */
    state: string | null;
    leaders: string | null;
    won: boolean;
  }[];
  source: string;
  reference: string | null;
})[];

type Row = Omit<EventsFile[number], keyof Dating | 'from' | 'to'> & {
  dated: string;
  calendar: Calendar;
};

export async function buildEvents(database: Database): Promise<EventsFile> {
  const { rows } = await sql<Row>`
    SELECT v.slug, name_es AS name, v.kind, dated, calendar, result,
      ARRAY[round(ST_X(location)::numeric, 4)::float8, round(ST_Y(location)::numeric, 4)::float8] AS point,
      CASE WHEN p.id IS NOT NULL THEN
        json_build_object('slug', p.slug, 'name', coalesce(name_of(p.id, 'es'), name_of(p.id, 'en')))
      END AS place,
      (
        SELECT coalesce(json_agg(json_build_object(
          'role', role, 'name', party.name, 'state', e.slug, 'leaders', leaders, 'won', won
        ) ORDER BY position), '[]')
        FROM event_party party LEFT JOIN entity e ON e.id = current_entity(party.entity_id)
        WHERE party.version_id = v.version_id
      ) AS parties,
      s.title AS source, nullif(s.url, '') AS reference
    FROM event v
    LEFT JOIN entity p ON p.id = place_id
    JOIN citation c ON c.event_version_id = v.version_id JOIN source s ON s.id = c.source_id
    ORDER BY v.valid, v.slug
  `.execute(database);
  return rows.map(({ dated, calendar, ...row }) => {
    const dating = fromEdtf(dated, calendar);
    return { ...row, ...dating, from: dating.first.year, to: dating.last.year };
  });
}
