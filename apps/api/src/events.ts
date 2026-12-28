import type { Database } from '@histograph/db';
import { type Calendar, type Dating, fromEdtf } from '@histograph/domain';
import { type RawBuilder, sql } from 'kysely';

export type EventKind = 'battle' | 'siege' | 'treaty' | 'other';
export type EventRole = 'attacker' | 'defender' | 'signatory' | 'mediator' | 'other';

/** What happened in a place on a date. It is not an entity. */
export interface HistoricalEvent extends Dating {
  id: string;
  slug: string;
  kind: EventKind;
  name: string;
  englishName: string | null;
  longitude: number;
  latitude: number;
  /** The city where it happened, if it is on the map. */
  placeSlug: string | null;
  placeName: string | null;
  /** In Spanish. */
  result: string | null;
}

export interface EventParty {
  role: EventRole;
  /** In Spanish. */
  name: string;
  /** Its state or its region on the map, if it is one. */
  slug: string | null;
  leaders: string | null;
  won: boolean;
}

const select = sql`
  SELECT version_id AS id, v.slug, v.kind, name_es AS name, name_en AS "englishName", dated,
    calendar, ST_X(location) AS longitude, ST_Y(location) AS latitude, result,
    p.slug AS "placeSlug", coalesce(name_of(p.id, 'es'), name_of(p.id, 'en'), p.slug) AS "placeName"
  FROM event v LEFT JOIN entity p ON p.id = place_id
`;
type Row = Omit<HistoricalEvent, keyof Dating> & { dated: string; calendar: Calendar };
const toEvent = ({ dated, calendar, ...row }: Row): HistoricalEvent => ({
  ...row,
  ...fromEdtf(dated, calendar),
});

export async function listEvents(database: Database): Promise<HistoricalEvent[]> {
  const { rows } = await sql<Row>`${select} ORDER BY name_es, v.slug`.execute(database);
  return rows.map(toEvent);
}

export async function findEvent(database: Database, slug: string): Promise<HistoricalEvent | null> {
  const { rows } = await sql<Row>`${select} WHERE v.slug = ${slug}`.execute(database);
  return rows[0] ? toEvent(rows[0]) : null;
}

export const partiesOfEvent = (database: Database, version: string) =>
  parties(database, sql`event_party p WHERE version_id = ${version}`);
export const partiesOfEventChange = (database: Database, change: string) =>
  parties(database, sql`change_dated_event_party p WHERE change_id = ${change}`);

async function parties(database: Database, from: RawBuilder<unknown>): Promise<EventParty[]> {
  const { rows } = await sql<EventParty>`
    SELECT role, p.name, leaders, won,
      (SELECT slug FROM entity WHERE id = current_entity(p.entity_id)) AS slug
    FROM ${from} ORDER BY position
  `.execute(database);
  return rows;
}
