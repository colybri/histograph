import type { Database } from '@histograph/db';
import {
  type Calendar,
  type Dating,
  fromEdtf,
  type HistoricalDate,
  type Span,
  scheduleMovements,
} from '@histograph/domain';
import { sql } from 'kysely';

/** All the campaigns of all the wars, in the order in which they started. */
export type CampaignsFile = (Dating & {
  slug: string;
  name: string;
  /** The years of its dates, as its source gives them. */
  from: number;
  to: number;
  /** The address of its war, and which of its sides it is of, counting from 1. */
  war: string | null;
  side: number | null;
  sideName: string;
  leaders: string | null;
  result: string | null;
  /** The addresses of its battles and its other events. */
  events: string[];
  movements: (Movement & Span)[];
  source: string;
  reference: string | null;
})[];

interface Movement {
  name: string | null;
  /** Longitude and latitude of each point, in degrees, in the direction of the army. */
  line: [number, number][];
  medium: 'land' | 'sea' | 'river' | 'rail';
  departed: HistoricalDate;
  arrived: HistoricalDate;
  source: string;
  reference: string | null;
  locator: string;
}

type Row = Omit<CampaignsFile[number], keyof Dating | 'from' | 'to' | 'movements'> & {
  dated: string;
  calendar: Calendar;
  movements: (Omit<Movement, 'departed' | 'arrived'> & { departed: string; arrived: string })[];
};

/** In degrees: less than a pixel at the closest zoom. */
const TOLERANCE = 0.003;

export async function buildCampaigns(database: Database): Promise<CampaignsFile> {
  const { rows } = await sql<Row>`
    SELECT v.slug, v.name_es AS name, v.dated, v.calendar, war.slug AS war,
      (
        SELECT count(*)::int FROM war_side side JOIN war_side own USING (version_id)
        WHERE version_id = war.version_id AND own.side_id = v.side_id
          AND side.position <= own.position
        HAVING count(*) > 0
      ) AS side,
      coalesce(
        (SELECT name FROM war_side WHERE version_id = war.version_id AND side_id = v.side_id),
        v.side_name
      ) AS "sideName",
      v.leaders, v.result,
      ARRAY(
        SELECT event.slug FROM campaign_event JOIN event ON event.id = event_id
        WHERE campaign_event.version_id = v.version_id ORDER BY event.valid, event.slug
      ) AS events,
      (
        SELECT coalesce(json_agg(json_build_object(
          'name', m.name, 'medium', medium, 'departed', departed, 'arrived', arrived,
          'line', ST_AsGeoJSON(ST_Simplify(geom, ${TOLERANCE}, true), 4)::json -> 'coordinates',
          'source', source_title, 'reference', source_url, 'locator', m.locator
        ) ORDER BY position), '[]')
        FROM campaign_movement m WHERE m.version_id = v.version_id
      ) AS movements,
      s.title AS source, nullif(s.url, '') AS reference
    FROM campaign v
    LEFT JOIN war ON war.id = v.war_id
    JOIN citation c ON c.campaign_version_id = v.version_id JOIN source s ON s.id = c.source_id
    ORDER BY v.valid, v.slug
  `.execute(database);
  return rows.map(({ dated, calendar, movements, ...row }) => {
    const dating = fromEdtf(dated, calendar);
    const read = (text: string) => fromEdtf(text, calendar).first;
    const own = movements.map((movement) => ({
      ...{ ...movement, departed: read(movement.departed), arrived: read(movement.arrived) },
    }));
    const spans = scheduleMovements(dating, own);
    return {
      ...{ ...row, ...dating, from: dating.first.year, to: dating.last.year },
      movements: own.map((movement, i) => ({ ...movement, ...(spans[i] as Span) })),
    };
  });
}
