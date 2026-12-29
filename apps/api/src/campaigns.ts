import type { Database } from '@histograph/db';
import { type Calendar, type Dating, fromEdtf, type HistoricalDate } from '@histograph/domain';
import { sql } from 'kysely';
import type { LegDetails, LineString, OwnSource } from './routes.ts';

/** The way of an army of one side of a war. It is not an entity. */
export interface Campaign extends Dating {
  id: string;
  slug: string;
  name: string;
  englishName: string | null;
  warSlug: string | null;
  warName: string | null;
  sideId: string | null;
  /** Whose army it was, in Spanish. */
  sideName: string;
  leaders: string | null;
  /** In Spanish. */
  result: string | null;
}

export interface CampaignMovement {
  /** In Spanish. */
  name: string | null;
  line: LineString;
  medium: LegDetails['medium'];
  departed: HistoricalDate;
  arrived: HistoricalDate;
  /** Nothing if a change gives it the same one as the rest. */
  source: OwnSource | null;
}
export interface CampaignEvent {
  slug: string;
  /** In Spanish. */
  name: string;
  first: HistoricalDate;
}

/** How its side is called now, or how it was if that side is no longer in the war. */
export const sideNameOf = (campaign: ReturnType<typeof sql>) => sql`coalesce((
  SELECT side.name FROM war_side side JOIN war ON war.version_id = side.version_id
  WHERE war.id = ${campaign}.war_id AND side.side_id = ${campaign}.side_id
), ${campaign}.side_name)`;

const select = sql`
  SELECT v.version_id AS id, v.slug, v.name_es AS name, v.name_en AS "englishName", v.dated,
    v.calendar, w.slug AS "warSlug", w.name_es AS "warName", v.side_id AS "sideId",
    ${sideNameOf(sql`v`)} AS "sideName", v.leaders, v.result
  FROM campaign v LEFT JOIN war w ON w.id = v.war_id
`;
type Row = Omit<Campaign, keyof Dating> & { dated: string; calendar: Calendar };
const toCampaign = ({ dated, calendar, ...row }: Row): Campaign => ({
  ...{ ...row, ...fromEdtf(dated, calendar) },
});

export async function listCampaigns(database: Database): Promise<Campaign[]> {
  const { rows } = await sql<Row>`${select} ORDER BY v.name_es, v.slug`.execute(database);
  return rows.map(toCampaign);
}

export async function findCampaign(database: Database, slug: string): Promise<Campaign | null> {
  const { rows } = await sql<Row>`${select} WHERE v.slug = ${slug}`.execute(database);
  return rows[0] ? toCampaign(rows[0]) : null;
}

type Owner = 'campaign' | 'change_campaign';
const ownerOf = (of: Owner) => sql.ref(of === 'campaign' ? 'own.version_id' : 'own.change_id');

/** Of a version of a campaign, or of a change of it. In order. */
export async function movementsOf(
  database: Database,
  of: Owner,
  id: string,
): Promise<CampaignMovement[]> {
  const { rows } = await sql<{
    name: string | null;
    line: string;
    medium: LegDetails['medium'];
    departed: string;
    arrived: string;
    title: string | null;
    url: string | null;
    locator: string;
  }>`
    SELECT name, ST_AsGeoJSON(geom, 5) AS line, medium, departed, arrived, source_title AS title,
      source_url AS url, locator
    FROM ${sql.table(`${of}_movement`)} own WHERE ${ownerOf(of)} = ${id} ORDER BY position
  `.execute(database);
  // The calendar does not change what is written.
  const read = (text: string) => fromEdtf(text, 'julian').first;
  return rows.map(({ name, line, medium, departed, arrived, title, url, locator }) => ({
    ...{ name, line: JSON.parse(line), medium },
    ...{ departed: read(departed), arrived: read(arrived) },
    source: title === null ? null : { title, url, locator },
  }));
}

/** Without the ones that are no longer on the map. */
export async function eventsOfCampaign(
  database: Database,
  of: Owner,
  id: string,
): Promise<CampaignEvent[]> {
  const { rows } = await sql<{ slug: string; name: string; dated: string; calendar: Calendar }>`
    SELECT event.slug, event.name_es AS name, event.dated, event.calendar
    FROM ${sql.table(`${of}_event`)} own JOIN event ON event.id = own.event_id
    WHERE ${ownerOf(of)} = ${id} ORDER BY event.valid, event.slug
  `.execute(database);
  return rows.map(({ slug, name, dated, calendar }) => ({
    ...{ slug, name, first: fromEdtf(dated, calendar).first },
  }));
}
