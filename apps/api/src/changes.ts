import { randomUUID } from 'node:crypto';
import type { Database, MigrationCause } from '@histograph/db';
import {
  type Calendar,
  type Dating,
  FIRST_YEAR,
  fromEdtf,
  type HistoricalDate,
  hasRole,
  scheduleLegs,
  scheduleMovements,
  toEdtf,
  toPostgresDays,
  toPostgresRange,
} from '@histograph/domain';
import { type RawBuilder, sql } from 'kysely';
import type { Viewer } from './auth.ts';
import { type MultiPolygon, readMultiPolygon } from './borders.ts';
import { sideNameOf } from './campaigns.ts';
import type { City, Entity } from './entities.ts';
import { badInput, FORBIDDEN, fail } from './errors.ts';
import type { BattleForm, EventKind, EventParty } from './events.ts';
import { isId } from './members.ts';
import { type Period, toPeriod, years } from './period.ts';
import type { PlaceName } from './place-names.ts';
import {
  type ResourceKind,
  readDoi,
  readIsbn,
  readLanguage,
  readWhole,
  requireComplete,
} from './resources.ts';
import { findSubtype } from './route-subtypes.ts';
import {
  type LegDetails,
  type ParticipantRole,
  type RouteKind,
  readLine,
  type StopRole,
} from './routes.ts';
import { MAX_DESCRIPTION, readStages, type StageInput } from './stages.ts';
import { inTransaction } from './transaction.ts';
import type { WarKind } from './wars.ts';

type Text = string | null | undefined;

interface Common extends Period {
  id: string;
  status: 'draft' | 'review' | 'published' | 'rejected' | 'undone';
  /** The tables of the map have it. */
  applied: boolean;
  /** The map still has to catch up with its status. */
  updating: boolean;
  problem: 'no_land' | 'no_entity' | 'no_years' | 'failed' | null;
  /** It is part of the history, so it cannot be deleted. */
  wasPublished: boolean;
  authorId: string;
  authorName: string;
  /** The key of the program that sent it. Nothing if it comes from the panel. */
  apiKeyId: string | null;
  apiKeyName: string | null;
  /** The file that it came in. */
  batchId: string | null;
  batchRow: number | null;
  updatedAt: Date;
  /** Nothing for what is not on the map yet. */
  slug: string | null;
  /** The change that adds what this one is about, if it is another one and the map still lacks it. */
  addedBy: string | null;
  name: string;
  /** Only for what is not on the map yet, like the next one. */
  englishName: string | null;
  wikidataId: string | null;
  newDescription: string | null;
  sourceTitle: string;
  sourceUrl: string | null;
  locator: string;
  note: string;
}
/** In those years, a state had these borders. */
export interface StateChange extends Common {
  kind: 'state';
  entityKind: 'polity' | 'region';
  /** It is, or it will be if it is new, an archaeological culture. */
  isCulture: boolean;
  borderPrecision: 'approximate' | 'moderate' | 'legal';
  areaKm2: number;
}
/** The city or the site was there in those years. */
export interface CityChange extends Common, City {
  kind: 'city';
  entityKind: 'city' | 'site';
}
/** In those years, the entity had, or did not have, this relation with another. */
export interface RelationChange extends Common {
  kind: 'relation';
  type: string;
  typeName: string;
  holds: boolean;
  objectSlug: string | null;
  objectName: string;
}
/**
 * In those years, it had these names, or it is called so as a whole if it is general. Nothing in
 * the language that does not change.
 */
export interface NameChange extends Common {
  kind: 'name';
  newName: string | null;
  newEnglishName: string | null;
  isGeneral: boolean;
}
/** Its years are the ones that the state has on the map, because a colour has none. */
export interface ColourChange extends Common {
  kind: 'colour';
  hue: number;
  shade: number;
}
/** It is a state or a region, in all its years. */
export interface KindChange extends Common {
  kind: 'kind';
  newKind: 'polity' | 'region';
  newCulture: boolean;
}
/** What its card says of it, or nothing to take it away. */
export interface DescriptionChange extends Common {
  kind: 'description';
  entityKind: Entity['kind'];
  description: string | null;
}
/** The land was in dispute in those years, or it never was. */
export interface DisputeChange extends Common {
  kind: 'dispute';
  disputeName: string;
  disputeEnglishName: string;
  disputeHolds: boolean;
}
/** A place or a people was called so in those years, or that name was never there. */
export interface PlaceNameChange extends Common {
  kind: 'placeName';
  placeKind: PlaceName['kind'];
  placeName: string;
  placeEnglishName: string | null;
  longitude: number;
  latitude: number;
  placeHolds: boolean;
  usedBySlug: string | null;
  usedByName: string;
  refersToSlug: string | null;
  refersToName: string | null;
}
/** The route was there in those years, or it never was. */
export interface RouteChange extends Common {
  kind: 'route';
  routeKind: RouteKind;
  routeSubtype: string | null;
  routeSubtypeName: string | null;
  otherKinds: RouteKind[];
  routeName: string;
  routeEnglishName: string | null;
  routeDescription: string | null;
  resource: string | null;
  journey: boolean;
  routeCalendar: Calendar;
  routeHolds: boolean;
  /** The larger one. */
  parentSlug: string | null;
  parentName: string | null;
  ofWarSlug: string | null;
  ofWarName: string | null;
  causes: MigrationCause[];
}
/** It happened on that date, or it never did. */
export interface EventChange extends Common, Dating {
  kind: 'event';
  eventKind: EventKind;
  forms: BattleForm[];
  eventName: string;
  eventEnglishName: string | null;
  longitude: number;
  latitude: number;
  eventPlaceSlug: string | null;
  eventPlaceName: string | null;
  result: string | null;
  /** The war that it was part of. */
  ofWarSlug: string | null;
  ofWarName: string | null;
  /** The siege that it was part of. */
  ofSiegeSlug: string | null;
  ofSiegeName: string | null;
  eventHolds: boolean;
}
/** It happened in those years, or it never did. */
export interface WarChange extends Common, Dating {
  kind: 'war';
  warKind: WarKind;
  warName: string;
  warEnglishName: string | null;
  parentSlug: string | null;
  parentName: string | null;
  result: string | null;
  warHolds: boolean;
}
/** An army made that way on those dates, or it never did. */
export interface CampaignChange extends Common, Dating {
  kind: 'campaign';
  campaignName: string;
  campaignEnglishName: string | null;
  ofWarSlug: string | null;
  ofWarName: string | null;
  sideId: string | null;
  sideName: string;
  leaders: string | null;
  result: string | null;
  campaignHolds: boolean;
}
/** All that the cards will have of a resource. */
export interface ResourceChange extends Common {
  kind: 'resource';
  resourceKind: ResourceKind;
  resourceHolds: boolean;
}
/** All the stages of a state. */
export interface StagesChange extends Common {
  kind: 'stages';
}
/** It leaves the map, and another one takes its years. */
export interface MergeChange extends Common {
  kind: 'merge';
  intoSlug: string | null;
  intoName: string;
}
export type Change =
  | StateChange
  | CityChange
  | RelationChange
  | NameChange
  | ColourChange
  | KindChange
  | DisputeChange
  | PlaceNameChange
  | RouteChange
  | EventChange
  | WarChange
  | CampaignChange
  | ResourceChange
  | StagesChange
  | DescriptionChange
  | MergeChange;

/** Of what a program sends, or comes in a file. */
export interface Origin {
  apiKeyId: string | null;
  idempotencyKey?: string | null;
  batch?: { id: string; row: number };
}

export interface CommonInput extends Period {
  source: { title: string; url?: Text; locator: string };
  note?: Text;
}
type Flag = boolean | null | undefined;
type NewEntity =
  { name: string; englishName: string; wikidataId?: Text; description?: Text } | null | undefined;
type NewState = (NonNullable<NewEntity> & { isRegion?: Flag; isCulture?: Flag }) | null;
type NewCity = (NonNullable<NewEntity> & { isSite?: Flag }) | null;
export interface StateChangeInput extends CommonInput {
  slug?: Text;
  newState?: NewState | undefined;
  borderPrecision: StateChange['borderPrecision'];
  borders?: unknown;
  /** Only the outline of an empire, because its members have the land. */
  composed?: boolean;
}
export interface CityChangeInput extends CommonInput {
  slug?: Text;
  newCity?: NewCity | undefined;
  longitude: number;
  latitude: number;
  since: City['since'];
}
export interface RelationChangeInput extends CommonInput {
  subject: string;
  type: string;
  object: string;
  holds: boolean;
}

export interface NameChangeInput extends CommonInput {
  slug: string;
  /** Then its years are the ones that it has on the map, because such a name has none. */
  isGeneral?: boolean | null | undefined;
  name?: Text;
  englishName?: Text;
}
export interface DisputeChangeInput extends CommonInput {
  /** Nothing for a new one. */
  slug?: Text;
  name: string;
  englishName: string;
  holds: boolean;
  borders?: unknown;
  parties: {
    role: 'controls' | 'claims';
    name: string;
    slug?: Text;
    from?: number | null | undefined;
    to?: number | null | undefined;
  }[];
}
export interface PlaceNameChangeInput extends CommonInput {
  /** Nothing for a new one. */
  slug?: Text;
  kind: PlaceName['kind'];
  name: string;
  englishName?: Text;
  longitude: number;
  latitude: number;
  /** A state. */
  usedBy: string;
  /** A city or a region. */
  refersTo?: Text;
  holds: boolean;
}
/** Nothing for the first or the last year of what it is part of. */
interface SomeYears {
  from?: number | null | undefined;
  to?: number | null | undefined;
}
export interface RouteChangeInput extends CommonInput {
  /** Nothing for a new one. */
  slug?: Text;
  kind: RouteKind;
  /** The code or the name of one of the ones of its class. */
  subtype?: Text;
  otherKinds?: RouteKind[] | null | undefined;
  name: string;
  englishName?: Text;
  description?: Text;
  /** The only thing that was taken along it, for the programs of before the goods. */
  resource?: Text;
  goods?:
    | {
        name: string;
        direction?: LegDetails['direction'] | null | undefined;
        /** The place of the only leg that it went along, from 1. */
        leg?: number | null | undefined;
      }[]
    | null
    | undefined;
  figures?:
    | (SomeYears & {
        quantity: number;
        unit: string;
        /** Nothing for the one of the route. */
        source?: CommonInput['source'] | null | undefined;
      })[]
    | null
    | undefined;
  /** The address of the larger one. */
  parent?: Text;
  /** Only in a military one. */
  war?: Text;
  /** Only in a migration. */
  causes?: MigrationCause[] | null | undefined;
  /** It has no legs, because it only puts other routes together. */
  gathers?: boolean | null | undefined;
  holds: boolean;
  /** Whether it advances. Then each leg has its dates, and not some years. */
  journey?: boolean | null | undefined;
  /** Of its dates. */
  calendar?: Calendar | null | undefined;
  /** The line is GeoJSON, still to be checked. */
  legs: (SomeYears & { line?: unknown } & {
    [Detail in keyof LegDetails]?: LegDetails[Detail] | null | undefined;
  } & {
    branch?: Text;
    stage?: Text;
    departed?: DateInput | null | undefined;
    /** Nothing if it was the same one. */
    arrived?: DateInput | null | undefined;
    /** Nothing for the one of the route. */
    source?: CommonInput['source'] | null | undefined;
  })[];
  /**
   * Who took part in it. A state goes by its slug, or by the id of the change that adds it, and a
   * person or a people by their name.
   */
  states: (SomeYears & {
    slug?: Text;
    name?: Text;
    role?: ParticipantRole | null | undefined;
  })[];
  /** A city or a site by its slug, or a name with a point. */
  stops?:
    | {
        role: StopRole;
        slug?: Text;
        name?: Text;
        longitude?: number | null | undefined;
        latitude?: number | null | undefined;
        date?: DateInput | null | undefined;
      }[]
    | null
    | undefined;
}
export interface ResourceChangeInput {
  /** Nothing for a new one. */
  slug?: Text;
  kind: ResourceKind;
  title: string;
  url?: Text;
  authors?: Text;
  year?: number | null | undefined;
  language?: Text;
  publisher?: Text;
  minutes?: number | null | undefined;
  doi?: Text;
  isbn?: Text;
  licence?: Text;
  position?: number | null | undefined;
  /** Both or none. */
  from?: number | null | undefined;
  to?: number | null | undefined;
  /** The slugs of its cards. */
  entities: readonly string[];
  holds: boolean;
  note?: Text;
}
interface DateInput {
  year: number;
  month?: number | null | undefined;
  day?: number | null | undefined;
}
type MaybeDate = DateInput | null | undefined;
export interface EventChangeInput extends Omit<CommonInput, 'from' | 'to'> {
  /** Nothing for a new one. */
  slug?: Text;
  kind: EventKind;
  /** Only for a battle. */
  forms?: BattleForm[] | null | undefined;
  name: string;
  englishName?: Text;
  first: DateInput;
  /** Nothing if it was over at once. */
  last?: DateInput | null | undefined;
  approximate: boolean;
  calendar: Calendar;
  longitude: number;
  latitude: number;
  city?: Text;
  result?: Text;
  war?: Text;
  /** Only for a battle. */
  siege?: Text;
  holds: boolean;
  participants: {
    role: EventParty['role'];
    name: string;
    slug?: Text;
    leaders?: Text;
    won: boolean;
  }[];
}
export interface WarChangeInput extends Omit<CommonInput, 'from' | 'to'> {
  /** Nothing for a new one. */
  slug?: Text;
  kind: WarKind;
  name: string;
  englishName?: Text;
  first: DateInput;
  /** Nothing if it did not last longer than the first one. */
  last?: DateInput | null | undefined;
  approximate: boolean;
  calendar: Calendar;
  /** The larger war that it is part of. */
  parent?: Text;
  result?: Text;
  holds: boolean;
  sides: {
    /** Nothing for a new one. */
    id?: Text;
    name: string;
    won: boolean;
    members: {
      name: string;
      slug?: Text;
      joined?: DateInput | null | undefined;
      withdrew?: DateInput | null | undefined;
    }[];
  }[];
}
export interface CampaignChangeInput extends Omit<CommonInput, 'from' | 'to'> {
  /** Nothing for a new one. */
  slug?: Text;
  name: string;
  englishName?: Text;
  first: DateInput;
  /** Nothing if it did not last longer than the first one. */
  last?: DateInput | null | undefined;
  approximate: boolean;
  calendar: Calendar;
  /** Its war and one of the sides of that war, or whose army it was. */
  war?: Text;
  side?: Text;
  army?: Text;
  leaders?: Text;
  result?: Text;
  holds: boolean;
  movements: {
    name?: Text;
    line?: unknown;
    /** By land without it. */
    medium?: LegDetails['medium'] | null | undefined;
    departed: DateInput;
    /** Nothing if it was the same one. */
    arrived?: DateInput | null | undefined;
    /** Nothing for the one of the campaign. */
    source?: CommonInput['source'] | null | undefined;
  }[];
  events: string[];
}
export interface StagesChangeInput {
  slug: string;
  stages: StageInput[];
  source: CommonInput['source'];
  note?: Text;
}
export interface KindChangeInput {
  slug: string;
  isRegion: boolean;
  /** Without it, a state stays as it was. */
  isCulture?: Flag;
  note?: Text;
}
export interface DescriptionChangeInput {
  slug: string;
  description?: Text;
  source: CommonInput['source'];
  note?: Text;
}
export interface MergeChangeInput {
  slug: string;
  into: string;
  source: CommonInput['source'];
  note?: Text;
}
export interface ColourChangeInput {
  slug: string;
  hue: number;
  shade: number;
  note?: Text;
}

export const nameOf = (entity: RawBuilder<unknown>) => sql`(
  coalesce(name_of(${entity}, 'es'), name_of(${entity}, 'en'))
)`;

const select = sql`
  SELECT c.id, c.status, c.applied_at IS NOT NULL AS applied, c.problem,
    c.published_at IS NOT NULL AS "wasPublished",
    c.problem IS NULL AND c.status IN ('published', 'undone') AND (
      (c.status = 'published') <> (c.applied_at IS NOT NULL)
      OR (SELECT pending AND (t.valid IS NULL OR t.valid && years) FROM map_update)
    ) AS updating,
    c.author_id AS "authorId", m.name AS "authorName",
    c.api_key_id AS "apiKeyId", k.name AS "apiKeyName",
    c.batch_id AS "batchId", c.batch_row AS "batchRow",
    c.updated_at AS "updatedAt", coalesce(e.slug, dv.slug, pv.slug, wv.slug, vv.slug, zv.slug, av.slug, sv.slug) AS slug,
    coalesce(c.new_name_es, dv.name_es, pv.name_es, wv.name_es, vv.name_es, zv.name_es, av.name_es, sv.title, ${nameOf(sql`e.id`)}, e.slug, adding.new_name_es, '') AS name, adding.id AS "addedBy",
    c.new_name_en AS "englishName", c.new_wikidata_id AS "wikidataId",
    c.new_description AS "newDescription",
    ${years(sql`coalesce(t.valid, y.valid, r.valid, n.valid, h.valid, x.valid, d.valid, p.valid, w.valid, v.valid, z.valid, a.valid, g.valid, j.valid, b.valid, s.valid)`)},
    c.source_title AS "sourceTitle", c.source_url AS "sourceUrl", c.locator, c.note,
    CASE WHEN t.change_id IS NOT NULL THEN 'state'
      WHEN y.change_id IS NOT NULL THEN 'city'
      WHEN n.change_id IS NOT NULL THEN 'name'
      WHEN h.change_id IS NOT NULL THEN 'colour'
      WHEN x.change_id IS NOT NULL THEN 'kind'
      WHEN d.change_id IS NOT NULL THEN 'dispute'
      WHEN p.change_id IS NOT NULL THEN 'placeName'
      WHEN w.change_id IS NOT NULL THEN 'route'
      WHEN v.change_id IS NOT NULL THEN 'event'
      WHEN z.change_id IS NOT NULL THEN 'war'
      WHEN a.change_id IS NOT NULL THEN 'campaign'
      WHEN j.change_id IS NOT NULL THEN 'merge'
      WHEN b.change_id IS NOT NULL THEN 'description'
      WHEN s.change_id IS NOT NULL THEN 'resource'
      WHEN g.change_id IS NOT NULL THEN 'stages' ELSE 'relation' END AS kind,
    coalesce(e.kind, CASE WHEN coalesce(adding.new_region, c.new_region) THEN 'region'
      WHEN c.new_site THEN 'site'
      WHEN y.change_id IS NOT NULL THEN 'city' ELSE 'polity' END) AS "entityKind",
    coalesce(e.is_culture, adding.new_culture, c.new_culture) AS "isCulture", b.description,
    t.border_precision AS "borderPrecision", t.area_km2 AS "areaKm2",
    ST_X(coalesce(y.location, p.location, v.location)) AS longitude,
    ST_Y(coalesce(y.location, p.location, v.location)) AS latitude, y.since,
    n.name_es AS "newName", n.name_en AS "newEnglishName", n.is_general AS "isGeneral", h.hue, h.shade,
    x.kind AS "newKind", x.is_culture AS "newCulture", i.slug AS "intoSlug", coalesce(${nameOf(sql`i.id`)}, i.slug, '') AS "intoName",
    d.name_es AS "disputeName", d.name_en AS "disputeEnglishName", d.holds AS "disputeHolds",
    p.kind AS "placeKind", p.name_es AS "placeName", p.name_en AS "placeEnglishName",
    p.holds AS "placeHolds", u.slug AS "usedBySlug", coalesce(${nameOf(sql`u.id`)}, u.slug, '') AS "usedByName",
    f.slug AS "refersToSlug", coalesce(${nameOf(sql`f.id`)}, f.slug) AS "refersToName",
    w.kind AS "routeKind", w.subtype AS "routeSubtype", ws.name AS "routeSubtypeName",
    w.other_kinds AS "otherKinds", w.name_es AS "routeName", w.name_en AS "routeEnglishName",
    w.holds AS "routeHolds", w.description AS "routeDescription", w.resource,
    w.journey, w.calendar AS "routeCalendar", w.causes,
    wp.slug AS "parentSlug", wp.name_es AS "parentName",
    v.kind AS "eventKind", v.forms, v.name_es AS "eventName", v.name_en AS "eventEnglishName",
    coalesce(v.dated, z.dated, a.dated) AS dated, coalesce(v.calendar, z.calendar, a.calendar) AS calendar,
    coalesce(v.result, z.result, a.result) AS result, v.holds AS "eventHolds", l.slug AS "eventPlaceSlug",
    coalesce(${nameOf(sql`l.id`)}, l.slug) AS "eventPlaceName",
    q.slug AS "ofWarSlug", q.name_es AS "ofWarName",
    qs.slug AS "ofSiegeSlug", qs.name_es AS "ofSiegeName",
    s.kind AS "resourceKind", s.holds AS "resourceHolds",
    z.kind AS "warKind", z.name_es AS "warName", z.name_en AS "warEnglishName", z.holds AS "warHolds",
    a.name_es AS "campaignName", a.name_en AS "campaignEnglishName", a.holds AS "campaignHolds",
    a.side_id AS "sideId", ${sideNameOf(sql`a`)} AS "sideName", a.leaders,
    zp.slug AS "parentSlug", zp.name_es AS "parentName",
    r.type, rt.name AS "typeName", r.holds, o.slug AS "objectSlug", coalesce(${nameOf(sql`o.id`)}, o.slug, '') AS "objectName"
  FROM change c
  JOIN member m ON m.id = c.author_id
  LEFT JOIN api_key k ON k.id = c.api_key_id
  LEFT JOIN change_territory t ON t.change_id = c.id
  LEFT JOIN change_city y ON y.change_id = c.id
  LEFT JOIN change_relation r ON r.change_id = c.id
  LEFT JOIN change_name n ON n.change_id = c.id
  LEFT JOIN change_colour h ON h.change_id = c.id
  LEFT JOIN change_kind x ON x.change_id = c.id
  LEFT JOIN change_dispute d ON d.change_id = c.id
  LEFT JOIN change_place_name p ON p.change_id = c.id
  LEFT JOIN change_route w ON w.change_id = c.id
  LEFT JOIN route_subtype ws ON ws.code = w.subtype
  LEFT JOIN change_dated_event v ON v.change_id = c.id
  LEFT JOIN change_campaign a ON a.change_id = c.id
  LEFT JOIN war q ON q.id = coalesce(v.war_id, a.war_id, w.war_id)
  LEFT JOIN route wp ON wp.id = w.parent_id
  LEFT JOIN event qs ON qs.id = v.siege_id
  LEFT JOIN change_war z ON z.change_id = c.id
  LEFT JOIN war zp ON zp.id = z.parent_id
  LEFT JOIN entity l ON l.id = current_entity(v.place_id)
  LEFT JOIN entity u ON u.id = p.used_by_id
  LEFT JOIN entity f ON f.id = p.refers_to_id
  LEFT JOIN change_stages g ON g.change_id = c.id
  LEFT JOIN change_merge j ON j.change_id = c.id
  LEFT JOIN change_description b ON b.change_id = c.id
  LEFT JOIN change_resource s ON s.change_id = c.id
  LEFT JOIN entity i ON i.id = j.into_id
  LEFT JOIN dispute_version dv ON dv.dispute_id = c.entity_id AND dv.current
  LEFT JOIN place_name_version pv ON pv.place_name_id = c.entity_id AND pv.current
  LEFT JOIN route_version wv ON wv.route_id = c.entity_id AND wv.current
  LEFT JOIN event_version vv ON vv.event_id = c.entity_id AND vv.current
  LEFT JOIN war_version zv ON zv.war_id = c.entity_id AND zv.current
  LEFT JOIN campaign_version av ON av.campaign_id = c.entity_id AND av.current
  LEFT JOIN resource_version sv ON sv.resource_id = c.entity_id AND sv.current
  LEFT JOIN relation_type rt ON rt.code = r.type
  LEFT JOIN entity e ON e.id = c.entity_id
  LEFT JOIN entity o ON o.id = r.object_id
  -- What a change adds takes its id. Neither do the ones of a dispute, a route or the like have an
  -- entity, but they are not one.
  LEFT JOIN change adding ON adding.id = c.entity_id AND e.id IS NULL
    AND coalesce(d.change_id, p.change_id, w.change_id, v.change_id, z.change_id, a.change_id, s.change_id) IS NULL
`;

/** Which ones of a list someone wants. Nothing asks for all of them. */
export interface ListFilter {
  /** Part of a name, in any case and without accents. */
  text?: Text;
  status?: Change['status'] | null | undefined;
  /** The id of whoever made them. */
  author?: string | null | undefined;
  /** The slug of a state, a region or a city that they have something to do with. */
  about?: Text;
}
export const hasText = (value: RawBuilder<unknown>, text: Text) =>
  sql<boolean>`strpos(lower(unaccent(${value})), lower(unaccent(${text?.trim() ?? ''}::text))) > 0`;

/** The ones of a file, in its order. */
export async function listBatchChanges(
  database: Database,
  batch: string,
  first: number,
  skip = 0,
): Promise<Change[]> {
  if (!isId(batch)) return [];
  const { rows } = await sql<Change>`
    ${select} WHERE c.batch_id = ${batch}
    ORDER BY c.batch_row, c.entity_id IS NOT NULL, c.id LIMIT ${first} OFFSET ${skip}
  `.execute(database);
  return rows.map(toChange);
}

/**
 * The ones that wait for a review go first, and then the last ones that someone touched. The ones
 * of a file are apart, unless someone looks for something: then it does not matter how they came.
 */
export async function listChanges(
  database: Database,
  first: number,
  skip = 0,
  { text, status, author, about }: ListFilter = {},
): Promise<Change[]> {
  const looksFor = Boolean(text?.trim());
  const subject = sql`(SELECT current_entity(id) FROM entity WHERE slug = ${about ?? null})`;
  const { rows } = await sql<Change>`
    SELECT * FROM (
      ${select} WHERE (${looksFor || Boolean(about)} OR c.batch_id IS NULL)
        AND (${status ?? null}::text IS NULL OR c.status = ${status ?? null})
        AND (${author ?? null}::uuid IS NULL OR c.author_id = ${author ?? null})
        -- Also the ones of what was merged into it, the ends of its relations and its resources.
        AND (${!about} OR ${subject} IN (current_entity(c.entity_id), current_entity(r.object_id))
          OR ${subject} IN (
            SELECT current_entity(entity_id) FROM change_resource_entity WHERE change_id = c.id
          ))
    ) AS listed
    WHERE NOT ${looksFor}
      OR ${hasText(sql`concat_ws(' / ', name, "englishName", "newName", "newEnglishName", "intoName", "objectName", "disputeName", "placeName", "routeName", "eventName", "warName", "campaignName")`, text)}
    ORDER BY status = 'review' DESC, "updatedAt" DESC, id LIMIT ${first} OFFSET ${skip}
  `.execute(database);
  return rows.map(toChange);
}

export async function findChange(database: Database, id: string): Promise<Change | null> {
  if (!isId(id)) return null;
  const { rows } = await sql<Change>`${select} WHERE c.id = ${id}`.execute(database);
  return rows[0] ? toChange(rows[0]) : null;
}

/** The years of an event, a war or a campaign are the ones of its source, which can be in another calendar. */
function toChange(row: Change): Change {
  const change = toPeriod(row);
  if (change.kind !== 'event' && change.kind !== 'war' && change.kind !== 'campaign') return change;
  const dating = fromEdtf((row as unknown as { dated: string }).dated, change.calendar);
  return { ...change, ...dating, from: dating.first.year, to: dating.last.year };
}

export async function bordersOfChange(database: Database, id: string): Promise<MultiPolygon> {
  const { rows } = await sql<{ borders: string }>`
    SELECT ST_AsGeoJSON(geom, 5) AS borders FROM change_territory WHERE change_id = ${id}
  `.execute(database);
  return JSON.parse(rows[0]?.borders ?? 'null');
}

/** Editors keep to their own drafts, and administrators can also touch the ones of others. */
export const canEdit = (viewer: Viewer | null, change: Change): boolean =>
  viewer !== null &&
  change.status === 'draft' &&
  hasRole(viewer.role, viewer.id === change.authorId ? 'editor' : 'admin');

export const canDelete = (viewer: Viewer | null, change: Change): boolean =>
  canEdit(viewer, change) && !change.wasPublished;

async function requireDraft(database: Database, viewer: Viewer, id: string): Promise<Change> {
  const change = await findChange(database, id);
  if (!change) throw badInput('There is no such change');
  if (!canEdit(viewer, change)) throw fail(FORBIDDEN, 'This change is not yours, or not a draft');
  return change;
}

export async function saveStateChange(
  database: Database,
  viewer: Viewer,
  id: string | null,
  input: StateChangeInput,
  origin?: Origin,
): Promise<StateChange> {
  const borders = JSON.stringify(readMultiPolygon(input.borders));
  if (input.newState?.isRegion && input.newState.isCulture) {
    throw badInput('Only a state can be an archaeological culture');
  }
  const entity = {
    ...(await readEntity(database, input.slug, input.newState, ['polity', 'region'])),
    new_region: input.newState?.isRegion ?? false,
    new_culture: input.newState?.isCulture ?? false,
  };
  return save(
    database,
    viewer,
    id,
    'state',
    input,
    entity,
    origin,
    async (transaction, changeId, valid) => {
      const { numAffectedRows } = await sql`
      INSERT INTO change_territory (change_id, valid, geom, border_precision, composed)
      SELECT ${changeId}, ${valid}::daterange, geom, ${input.borderPrecision},
        ${input.composed ?? false}
      FROM ${repaired(borders)}
      WHERE NOT ST_IsEmpty(geom)
      -- Correcting an outline does not turn it into land.
      ON CONFLICT (change_id) DO UPDATE SET
        valid = excluded.valid, geom = excluded.geom, border_precision = excluded.border_precision
    `.execute(transaction);
      if (!numAffectedRows) throw noLand();
    },
  );
}

export async function saveCityChange(
  database: Database,
  viewer: Viewer,
  id: string | null,
  input: CityChangeInput,
  origin?: Origin,
): Promise<CityChange> {
  const location = toPoint(input);
  const entity = {
    ...(await readEntity(database, input.slug, input.newCity, ['city', 'site'])),
    new_site: input.newCity?.isSite ?? false,
  };
  return save(
    database,
    viewer,
    id,
    'city',
    input,
    entity,
    origin,
    async (transaction, changeId, valid) => {
      const row = { valid, since: input.since, location };
      await transaction
        .insertInto('change_city')
        .values({ change_id: changeId, ...row })
        .onConflict((conflict) => conflict.column('change_id').doUpdateSet(row))
        .execute();
    },
  );
}

function toPoint({ longitude, latitude }: { longitude: number; latitude: number }): string {
  if (!(Math.abs(longitude) <= 180 && Math.abs(latitude) <= 90)) {
    throw badInput('The point is out of the world');
  }
  return `SRID=4326;POINT(${longitude} ${latitude})`;
}

export async function saveRelationChange(
  database: Database,
  viewer: Viewer,
  id: string | null,
  input: RelationChangeInput,
  origin?: Origin,
): Promise<RelationChange> {
  const { type, holds } = input;
  const kinds = await database
    .selectFrom('relation_type')
    .selectAll()
    .where('code', '=', type)
    .executeTakeFirst();
  if (!kinds)
    throw badInput(`There is no relation "${type}"`, { column: 'type', problem: 'not_an_option' });
  const subject = await findId(database, input.subject, [
    kinds.subject_kind,
    ...(kinds.regions ? ['region'] : []),
    ...(kinds.sites ? ['site'] : []),
  ]);
  const object = await findId(database, input.object, kinds.object_kind, 'object');
  if (subject === object) throw badInput('A relation needs two different entities');
  const entity = { ...NOT_NEW, entity_id: subject };
  return save(
    database,
    viewer,
    id,
    'relation',
    input,
    entity,
    origin,
    async (transaction, changeId, valid) => {
      const row = { type, object_id: object, valid, holds };
      await transaction
        .insertInto('change_relation')
        .values({ change_id: changeId, ...row })
        .onConflict((conflict) => conflict.column('change_id').doUpdateSet(row))
        .execute();
    },
  );
}

export async function saveNameChange(
  database: Database,
  viewer: Viewer,
  id: string | null,
  input: NameChangeInput,
  origin?: Origin,
): Promise<NameChange> {
  const row = {
    name_es: input.name?.trim() ? text('name', input.name, 1, 200) : null,
    name_en: input.englishName?.trim() ? text('englishName', input.englishName, 1, 200) : null,
    is_general: input.isGeneral ?? false,
  };
  if (!row.name_es && !row.name_en) throw badInput('A change of name needs a name');
  const kinds = row.is_general ? (['polity', 'region'] as const) : undefined;
  const entity = { ...NOT_NEW, entity_id: await findId(database, input.slug, kinds) };
  const life = row.is_general ? await lifeOf(database, entity.entity_id, input.slug) : {};
  return save(
    database,
    viewer,
    id,
    'name',
    { ...input, ...life },
    entity,
    origin,
    async (transaction, changeId, valid) => {
      await transaction
        .insertInto('change_name')
        .values({ change_id: changeId, valid, ...row })
        .onConflict((conflict) => conflict.column('change_id').doUpdateSet({ valid, ...row }))
        .execute();
    },
  );
}

/** Some of the years of a dispute or of a route. Null for all of them. */
function toPart(whole: { from: number; to: number }, { from, to }: SomeYears): string | null {
  const first = from ?? whole.from;
  const last = to ?? whole.to;
  if (first < whole.from || last > whole.to || last < first) {
    throw badInput('The years of a part are out of the ones of the whole');
  }
  return first === whole.from && last === whole.to ? null : toPostgresRange(first, last);
}

const MAX_PARTIES = 30;

export async function saveDisputeChange(
  database: Database,
  viewer: Viewer,
  id: string | null,
  input: DisputeChangeInput,
): Promise<DisputeChange> {
  const borders = JSON.stringify(readMultiPolygon(input.borders));
  const names = {
    name_es: text('name', input.name, 1, 200),
    name_en: text('englishName', input.englishName, 1, 200),
  };
  if (!input.parties.length || input.parties.length > MAX_PARTIES) {
    throw badInput(`A dispute has from 1 to ${MAX_PARTIES} parties`);
  }
  const parties = await Promise.all(
    input.parties.map(async ({ role, name, slug, from, to }, position) => {
      return {
        ...{ position, role, name: text('party.name', name, 1, 200) },
        entity_id: slug ? await findId(database, slug, 'polity') : null,
        valid: toPart(input, { from, to }),
      };
    }),
  );
  const entity = input.slug
    ? { ...NOT_NEW, entity_id: await findDisputeId(database, input.slug) }
    : { ...NOT_NEW, entity_id: null, new_name_es: names.name_es, new_name_en: names.name_en };
  return save(
    database,
    viewer,
    id,
    'dispute',
    input,
    entity,
    undefined,
    async (transaction, changeId, valid) => {
      const { numAffectedRows } = await sql`
        INSERT INTO change_dispute (change_id, name_es, name_en, valid, geom, holds)
        SELECT ${changeId}, ${names.name_es}, ${names.name_en}, ${valid}::daterange, geom,
          ${input.holds}
        FROM ${repaired(borders)} WHERE NOT ST_IsEmpty(geom)
        ON CONFLICT (change_id) DO UPDATE SET name_es = excluded.name_es,
          name_en = excluded.name_en, valid = excluded.valid, geom = excluded.geom,
          holds = excluded.holds
      `.execute(transaction);
      if (!numAffectedRows) throw noLand();
      await transaction
        .deleteFrom('change_dispute_party')
        .where('change_id', '=', changeId)
        .execute();
      await transaction
        .insertInto('change_dispute_party')
        .values(parties.map((party) => ({ change_id: changeId, ...party })))
        .execute();
    },
  );
}

export async function savePlaceNameChange(
  database: Database,
  viewer: Viewer,
  id: string | null,
  input: PlaceNameChangeInput,
): Promise<PlaceNameChange> {
  const { kind, usedBy, refersTo, holds } = input;
  const row = {
    ...{ kind, holds, location: toPoint(input) },
    name_es: text('name', input.name, 1, 200),
    name_en: input.englishName?.trim() ? text('englishName', input.englishName, 1, 200) : null,
    used_by_id: await findId(database, usedBy, 'polity', 'usedBy'),
    refers_to_id: refersTo
      ? await findId(database, refersTo, ['city', 'region'], 'refersTo')
      : null,
  };
  const entity = input.slug
    ? { ...NOT_NEW, entity_id: await findPlaceNameId(database, input.slug) }
    : { ...NOT_NEW, entity_id: null, new_name_es: row.name_es, new_name_en: row.name_en };
  return save(
    database,
    viewer,
    id,
    'placeName',
    input,
    entity,
    undefined,
    async (transaction, changeId, valid) => {
      await transaction
        .insertInto('change_place_name')
        .values({ change_id: changeId, valid, ...row })
        .onConflict((conflict) => conflict.column('change_id').doUpdateSet({ valid, ...row }))
        .execute();
    },
  );
}

const readImportance = (importance: number | null | undefined) => {
  const value = importance ?? 2;
  if (![1, 2, 3].includes(value)) throw badInput('"importance" goes from 1 to 3');
  return value;
};
const MAX_LEGS = 100;
const MAX_ROUTE_STATES = 30;
const MAX_STOPS = 100;
const MAX_GOODS = 30;
const MAX_FIGURES = 50;

/** Of a part that can have another source than the whole. */
const toOwnSource = (source: CommonInput['source'] | null | undefined) => ({
  source_title: source ? text('source.title', source.title, 1, 300) : null,
  source_url: source ? readUrl(source.url) || null : null,
  locator: source ? text('source.locator', source.locator, 0, 300) : null,
});

export async function saveRouteChange(
  database: Database,
  viewer: Viewer,
  id: string | null,
  input: RouteChangeInput,
  origin?: Origin,
): Promise<RouteChange> {
  const { kind, holds } = input;
  const others = [...new Set(input.otherKinds ?? [])];
  if (others.includes(kind) || others.includes('river') || (kind === 'river' && others.length)) {
    throw badInput('The other classes cannot be its own one, and a river has none', {
      ...{ column: 'otherKinds', problem: 'not_an_option' },
    });
  }
  const own = input.slug ? await findRouteId(database, input.slug) : null;
  const is = (one: RouteKind) => kind === one || others.includes(one);
  const causes = [...new Set(input.causes ?? [])];
  if (causes.length && !is('migration')) throw badInput('Only a migration has causes');
  if (input.war?.trim() && !is('military')) throw badInput('Only a military route is of a war');
  if (input.parent?.trim() && kind === 'river') throw badInput('A river is not part of a route');
  const goods = toGoods(input);
  const row = {
    ...{ kind, holds, name_es: text('name', input.name, 1, 200) },
    parent_id: input.parent?.trim() ? await findRouteId(database, input.parent, 'parent') : null,
    ...{ war_id: input.war?.trim() ? await findWarId(database, input.war, 'war') : null, causes },
    ...{ subtype: await findSubtype(database, kind, input.subtype), other_kinds: others },
    name_en: input.englishName?.trim() ? text('englishName', input.englishName, 1, 200) : null,
    description: text('description', input.description ?? '', 0, MAX_DESCRIPTION) || null,
    resource: goods[0]?.name ?? null,
    ...{ journey: input.journey ?? false, calendar: input.calendar ?? 'gregorian' },
  };
  if (row.journey && kind === 'river') throw badInput('A river is not a journey');
  if (own && row.parent_id) await requireNotPart(database, row.parent_id, own);
  if (input.gathers) {
    if (input.legs.length || row.journey || kind === 'river') {
      throw badInput('What only puts other routes together has no legs of its own');
    }
  } else if (!input.legs.length || input.legs.length > MAX_LEGS) {
    throw badInput(`A route has from 1 to ${MAX_LEGS} legs`);
  }
  // A river can be of nobody.
  const fewest = kind === 'river' ? 0 : 1;
  if (input.states.length < fewest || input.states.length > MAX_ROUTE_STATES) {
    throw badInput(`This route has from ${fewest} to ${MAX_ROUTE_STATES} participants`);
  }
  const stops = input.stops ?? [];
  if (stops.length > MAX_STOPS) throw badInput(`A route has up to ${MAX_STOPS} stops`);
  const branches = input.legs.map(({ branch }) => text('branch', branch ?? '', 0, 200) || null);
  const trips = row.journey ? toTrips(input, row.calendar, branches) : null;
  const write = (date: HistoricalDate) => writeDate(date, row.calendar);
  const legs = input.legs.map(
    ({ line, medium, certainty, direction, importance, stage, source, from, to }, i) => ({
      ...{ position: i, valid: toPart(input, trips?.[i] ?? { from, to }) },
      ...{ branch: branches[i] ?? null, stage: text('stage', stage ?? '', 0, 200) || null },
      departed: trips?.[i] ? write(trips[i].departed) : null,
      arrived: trips?.[i] ? write(trips[i].arrived) : null,
      ...toOwnSource(source),
      medium: kind === 'river' ? 'river' : (medium ?? 'land'),
      certainty: certainty ?? 'approximate',
      direction: direction ?? (trips ? 'forward' : 'none'),
      importance: readImportance(importance),
      geom: sql<string>`ST_GeomFromGeoJSON(${JSON.stringify(readLine(line))})`,
    }),
  );
  const states = await Promise.all(
    input.states.map(async ({ slug, name, role, from, to }, position) => {
      if (Boolean(slug?.trim()) === Boolean(name?.trim())) {
        throw badInput('A participant is either a state or a name', { column: 'states' });
      }
      return {
        ...{ position, role: role ?? null, valid: toPart(input, { from, to }) },
        entity_id: slug?.trim() ? await findOwn(database, slug, ['polity'], 'states') : null,
        name: slug?.trim() ? null : text('participant.name', name ?? '', 1, 200),
      };
    }),
  );
  const places = await Promise.all(
    stops.map(async ({ role, slug, name, longitude, latitude, date }, position) => {
      const dated = date ? toDate(date) : null;
      if (dated && (dated.year < input.from || dated.year > input.to)) {
        throw badInput('A stop is out of the years of the route');
      }
      const common = { position, role, dated: dated && write(dated) };
      if (slug?.trim()) {
        const entity_id = await findOwn(database, slug, ['city', 'site'], 'stops');
        return { ...common, entity_id, name: null, location: null };
      }
      const point = { longitude: longitude ?? Number.NaN, latitude: latitude ?? Number.NaN };
      const own = { name: text('stop.name', name ?? '', 1, 200), location: toPoint(point) };
      return { ...common, entity_id: null, ...own };
    }),
  );
  const figures = toFigures(input);
  const entity = own
    ? { ...NOT_NEW, entity_id: own }
    : { ...NOT_NEW, entity_id: null, new_name_es: row.name_es, new_name_en: row.name_en };
  return save(
    database,
    viewer,
    id,
    'route',
    input,
    entity,
    origin,
    async (transaction, changeId, valid) => {
      const change_id = changeId;
      await transaction
        .insertInto('change_route')
        .values({ change_id, valid, ...row })
        .onConflict((conflict) => conflict.column('change_id').doUpdateSet({ valid, ...row }))
        .execute();
      for (const table of [
        ...(['change_route_leg', 'change_route_state', 'change_route_stop'] as const),
        ...(['change_route_good', 'change_route_figure'] as const),
      ]) {
        await transaction.deleteFrom(table).where('change_id', '=', change_id).execute();
      }
      if (legs.length) {
        await transaction
          .insertInto('change_route_leg')
          .values(legs.map((leg) => ({ change_id, ...leg })))
          .execute();
      }
      if (goods.length) {
        await transaction
          .insertInto('change_route_good')
          .values(goods.map((good) => ({ change_id, ...good })))
          .execute();
      }
      if (figures.length) {
        await transaction
          .insertInto('change_route_figure')
          .values(figures.map((figure) => ({ change_id, ...figure })))
          .execute();
      }
      if (places.length) {
        await transaction
          .insertInto('change_route_stop')
          .values(places.map((stop) => ({ change_id, ...stop })))
          .execute();
      }
      if (!states.length) return;
      await transaction
        .insertInto('change_route_state')
        .values(states.map((state) => ({ change_id, ...state })))
        .execute();
    },
  );
}

/** Without them, the only thing that the programs of before say. */
function toGoods({ goods, resource, legs }: RouteChangeInput) {
  const all = goods ?? (resource?.trim() ? [{ name: resource }] : []);
  if (all.length > MAX_GOODS) throw badInput(`A route has up to ${MAX_GOODS} goods`);
  return all.map(({ name, direction, leg }: NonNullable<typeof goods>[number], position) => {
    if (leg != null && !(leg >= 1 && leg <= legs.length)) {
      throw badInput('What was taken goes along one of the legs', { column: 'goods' });
    }
    return {
      ...{ position, name: text('good.name', name, 1, 300), direction: direction ?? 'none' },
      leg: leg == null ? null : leg - 1,
    };
  });
}

function toFigures(input: RouteChangeInput) {
  const all = input.figures ?? [];
  if (all.length > MAX_FIGURES) throw badInput(`A route has up to ${MAX_FIGURES} figures`);
  return all.map(({ quantity, unit, source, from, to }, position) => {
    if (!(quantity > 0 && quantity < 1e15)) {
      throw badInput('A figure is more than nothing', { column: 'figures' });
    }
    return {
      ...{ position, quantity, unit: text('figure.unit', unit, 1, 100) },
      ...{ valid: toPart(input, { from, to }), ...toOwnSource(source) },
    };
  });
}

/** It fails if there is no such day. */
function writeDate(date: HistoricalDate, calendar: Calendar): string {
  const dating = { first: date, last: date, approximate: false, calendar };
  toDays(dating);
  return toEdtf(dating);
}

/** When each leg of a journey left and arrived, and its years. They go in order in each branch. */
function toTrips(
  { from, to, legs }: RouteChangeInput,
  calendar: Calendar,
  branches: (string | null)[],
) {
  const trips = legs.map(({ departed, arrived }, i) => {
    if (!departed) throw badInput('Each leg of a journey has its dates', { column: 'legs' });
    const start = toDate(departed);
    return {
      branch: branches[i] ?? null,
      departed: start,
      arrived: arrived ? toDate(arrived) : start,
    };
  });
  const whole = (year: number) => ({ year, month: null, day: null });
  try {
    scheduleLegs({ first: whole(from), last: whole(to), approximate: false, calendar }, trips);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    throw badInput(`The dates of a leg are wrong: ${error.message}`);
  }
  return trips.map((trip) => ({ ...trip, from: trip.departed.year, to: trip.arrived.year }));
}

const MAX_CARDS = 50;

/** It cites no source: it is one itself. */
export async function saveResourceChange(
  database: Database,
  viewer: Viewer,
  id: string | null,
  input: ResourceChangeInput,
): Promise<ResourceChange> {
  const { kind, holds, from, to, note } = input;
  const lastYear = new Date().getUTCFullYear();
  const optional = (name: 'authors' | 'publisher' | 'licence') =>
    text(name, input[name] ?? '', 0, 300) || null;
  const hasYears = typeof from === 'number' && typeof to === 'number';
  if (!hasYears && (typeof from === 'number' || typeof to === 'number')) {
    throw badInput('The years that it is about go together', { column: 'from' });
  }
  // `save` checks the years, but they are turned into a range before.
  if (hasYears && to < from) throw badInput('"to" goes after "from"', { column: 'to' });
  const row = {
    ...{ kind, holds, title: text('title', input.title, 1, 300) },
    url: readUrl(input.url, 'url'),
    authors: optional('authors'),
    year: readWhole('year', input.year, 1, lastYear + 1),
    language: readLanguage(input.language),
    publisher: optional('publisher'),
    minutes: readWhole('minutes', input.minutes, 1, 10_000),
    doi: readDoi(input.doi),
    isbn: readIsbn(input.isbn),
    licence: optional('licence'),
    position: readWhole('position', input.position, 1, 1000),
    about: hasYears ? toPostgresRange(from, to) : null,
  };
  requireComplete(row);
  const slugs = [...new Set(input.entities)];
  if (!slugs.length || slugs.length > MAX_CARDS) {
    throw badInput(`A resource is in from 1 to ${MAX_CARDS} cards`, { column: 'entities' });
  }
  const kinds = ['polity', 'region', 'city', 'site'];
  const ids = await Promise.all(slugs.map((slug) => findId(database, slug, kinds, 'entities')));
  const entity = input.slug
    ? { ...NOT_NEW, entity_id: await findResourceId(database, input.slug) }
    : { ...NOT_NEW, entity_id: null, new_name_es: row.title };
  const period = hasYears ? { from, to } : await livesOf(database, ids);
  return save(
    database,
    viewer,
    id,
    'resource',
    { ...period, source: OWN_SOURCE, note },
    entity,
    undefined,
    async (transaction, change_id, valid) => {
      await transaction
        .insertInto('change_resource')
        .values({ change_id, valid, ...row })
        .onConflict((conflict) => conflict.column('change_id').doUpdateSet({ valid, ...row }))
        .execute();
      await transaction
        .deleteFrom('change_resource_entity')
        .where('change_id', '=', change_id)
        .execute();
      await transaction
        .insertInto('change_resource_entity')
        .values(ids.map((entity_id, position) => ({ change_id, position, entity_id })))
        .execute();
    },
  );
}

const MAX_EVENT_PARTIES = 30;

export async function saveEventChange(
  database: Database,
  viewer: Viewer,
  id: string | null,
  input: EventChangeInput,
): Promise<EventChange> {
  const { kind, holds, calendar, approximate, city, war, siege } = input;
  const first = toDate(input.first);
  const dating = { first, last: input.last ? toDate(input.last) : first, approximate, calendar };
  if (input.participants.length > MAX_EVENT_PARTIES) {
    throw badInput(`An event has up to ${MAX_EVENT_PARTIES} parties`);
  }
  const forms = [...new Set(input.forms ?? [])];
  if (forms.length && kind !== 'battle') throw badInput('Only a battle has forms');
  if (siege && kind !== 'battle') throw badInput('Only a battle is part of a siege');
  const row = {
    ...{ kind, forms, holds, calendar, location: toPoint(input) },
    ...{ valid: toDays(dating), dated: toEdtf(dating) },
    name_es: text('name', input.name, 1, 200),
    name_en: input.englishName?.trim() ? text('englishName', input.englishName, 1, 200) : null,
    place_id: city ? await findId(database, city, 'city', 'city') : null,
    result: input.result?.trim() ? text('result', input.result, 1, 500) : null,
    war_id: war ? await findWarId(database, war, 'war') : null,
    siege_id: siege ? await findSiegeId(database, siege) : null,
  };
  const parties = await Promise.all(
    input.participants.map(async ({ role, name, slug, leaders, won }, position) => ({
      ...{ position, role, won, name: text('party.name', name, 1, 200) },
      entity_id: slug ? await findId(database, slug, ['polity', 'region']) : null,
      leaders: leaders?.trim() ? text('party.leaders', leaders, 1, 300) : null,
    })),
  );
  const entity = input.slug
    ? { ...NOT_NEW, entity_id: await findEventId(database, input.slug) }
    : { ...NOT_NEW, entity_id: null, new_name_es: row.name_es, new_name_en: row.name_en };
  if (row.siege_id && row.siege_id === entity.entity_id) {
    throw badInput('An event cannot be part of itself');
  }
  return save(
    database,
    viewer,
    id,
    'event',
    { ...input, from: dating.first.year, to: dating.last.year },
    entity,
    undefined,
    async (transaction, change_id) => {
      await transaction
        .insertInto('change_dated_event')
        .values({ change_id, ...row })
        .onConflict((conflict) => conflict.column('change_id').doUpdateSet(row))
        .execute();
      await transaction
        .deleteFrom('change_dated_event_party')
        .where('change_id', '=', change_id)
        .execute();
      if (!parties.length) return;
      await transaction
        .insertInto('change_dated_event_party')
        .values(parties.map((party) => ({ change_id, ...party })))
        .execute();
    },
  );
}

const MAX_SIDES = 10;
const MAX_MEMBERS = 100;

export async function saveWarChange(
  database: Database,
  viewer: Viewer,
  id: string | null,
  input: WarChangeInput,
): Promise<WarChange> {
  const { kind, holds, calendar, approximate, parent } = input;
  const first = toDate(input.first);
  const dating = { first, last: input.last ? toDate(input.last) : first, approximate, calendar };
  if (input.sides.length < 2 || input.sides.length > MAX_SIDES) {
    throw badInput(`A war has from 2 to ${MAX_SIDES} sides`);
  }
  if (input.sides.some(({ members }) => !members.length || members.length > MAX_MEMBERS)) {
    throw badInput(`A side has from 1 to ${MAX_MEMBERS} members`);
  }
  const own = input.slug ? await findWarId(database, input.slug, 'slug') : null;
  const row = {
    ...{ kind, holds, calendar, valid: toDays(dating), dated: toEdtf(dating) },
    name_es: text('name', input.name, 1, 200),
    name_en: input.englishName?.trim() ? text('englishName', input.englishName, 1, 200) : null,
    parent_id: parent ? await findWarId(database, parent, 'parent') : null,
    result: input.result?.trim() ? text('result', input.result, 1, 500) : null,
  };
  if (own && row.parent_id) await requireNotInside(database, row.parent_id, own);
  // The campaigns know their side by its id, so the ones that it already had stay.
  const known = input.sides.flatMap(({ id }) => id ?? []);
  if (new Set(known).size < known.length || !known.every(isId)) {
    throw badInput('Each side has its own id');
  }
  const sides = input.sides.map(({ id, name, won }, position) => ({
    ...{ position, won, side_id: id ?? randomUUID(), name: text('side.name', name, 1, 200) },
  }));
  const members = await Promise.all(
    input.sides.flatMap(({ members }, side) =>
      members.map(async ({ name, slug, joined, withdrew }, position) => ({
        ...{ side, position, name: text('member.name', name, 1, 200) },
        entity_id: slug ? await findId(database, slug, ['polity', 'region']) : null,
        ...toStay(dating, joined, withdrew),
      })),
    ),
  );
  const entity = own
    ? { ...NOT_NEW, entity_id: own }
    : { ...NOT_NEW, entity_id: null, new_name_es: row.name_es, new_name_en: row.name_en };
  return save(
    database,
    viewer,
    id,
    'war',
    { ...input, from: dating.first.year, to: dating.last.year },
    entity,
    undefined,
    async (transaction, change_id) => {
      await transaction
        .insertInto('change_war')
        .values({ change_id, ...row })
        .onConflict((conflict) => conflict.column('change_id').doUpdateSet(row))
        .execute();
      // With their members.
      await transaction.deleteFrom('change_war_side').where('change_id', '=', change_id).execute();
      await transaction
        .insertInto('change_war_side')
        .values(sides.map((side) => ({ change_id, ...side })))
        .execute();
      await transaction
        .insertInto('change_war_member')
        .values(members.map((member) => ({ change_id, ...member })))
        .execute();
    },
  );
}

const MAX_MOVEMENTS = 100;
const MAX_CAMPAIGN_EVENTS = 200;

export async function saveCampaignChange(
  database: Database,
  viewer: Viewer,
  id: string | null,
  input: CampaignChangeInput,
): Promise<CampaignChange> {
  const { holds, calendar, approximate } = input;
  const first = toDate(input.first);
  const dating = { first, last: input.last ? toDate(input.last) : first, approximate, calendar };
  if (!input.movements.length || input.movements.length > MAX_MOVEMENTS) {
    throw badInput(`A campaign has from 1 to ${MAX_MOVEMENTS} movements`);
  }
  if (input.events.length > MAX_CAMPAIGN_EVENTS) {
    throw badInput(`A campaign has up to ${MAX_CAMPAIGN_EVENTS} events`);
  }
  const row = {
    ...{ holds, calendar, valid: toDays(dating), dated: toEdtf(dating) },
    name_es: text('name', input.name, 1, 200),
    name_en: input.englishName?.trim() ? text('englishName', input.englishName, 1, 200) : null,
    leaders: input.leaders?.trim() ? text('leaders', input.leaders, 1, 300) : null,
    result: input.result?.trim() ? text('result', input.result, 1, 500) : null,
    ...(input.war
      ? await findSide(database, input.war, input.side ?? '')
      : { war_id: null, side_id: null, side_name: text('army', input.army ?? '', 1, 200) }),
  };
  const ways = input.movements.map((movement) => {
    const departed = toDate(movement.departed);
    return { departed, arrived: movement.arrived ? toDate(movement.arrived) : departed };
  });
  try {
    scheduleMovements(dating, ways);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    throw badInput(`The dates of a movement are wrong: ${error.message}`);
  }
  const write = (date: HistoricalDate) =>
    toEdtf({ ...dating, first: date, last: date, approximate: false });
  const movements = input.movements.map(({ name, line, medium, source }, position) => ({
    ...{ position, medium: medium ?? ('land' as const) },
    name: name?.trim() ? text('movement.name', name, 1, 200) : null,
    geom: sql<string>`ST_GeomFromGeoJSON(${JSON.stringify(readLine(line))})`,
    departed: write(ways[position]?.departed ?? first),
    arrived: write(ways[position]?.arrived ?? first),
    ...toOwnSource(source),
  }));
  const events = await Promise.all(
    [...new Set(input.events)].map((slug) => findEventId(database, slug, 'events')),
  );
  const entity = input.slug
    ? { ...NOT_NEW, entity_id: await findCampaignId(database, input.slug) }
    : { ...NOT_NEW, entity_id: null, new_name_es: row.name_es, new_name_en: row.name_en };
  return save(
    database,
    viewer,
    id,
    'campaign',
    { ...input, from: dating.first.year, to: dating.last.year },
    entity,
    undefined,
    async (transaction, change_id) => {
      await transaction
        .insertInto('change_campaign')
        .values({ change_id, ...row })
        .onConflict((conflict) => conflict.column('change_id').doUpdateSet(row))
        .execute();
      for (const table of ['change_campaign_movement', 'change_campaign_event'] as const) {
        await transaction.deleteFrom(table).where('change_id', '=', change_id).execute();
      }
      await transaction
        .insertInto('change_campaign_movement')
        .values(movements.map((movement) => ({ change_id, ...movement })))
        .execute();
      if (!events.length) return;
      await transaction
        .insertInto('change_campaign_event')
        .values(events.map((event_id) => ({ change_id, event_id })))
        .execute();
    },
  );
}

/** One of the sides that a war has now. */
async function findSide(database: Database, war: string, side: string) {
  const war_id = await findWarId(database, war, 'war');
  const { rows } = await sql<{ name: string }>`
    SELECT side.name FROM war JOIN war_side side USING (version_id)
    WHERE war.id = ${war_id} AND side.side_id::text = ${side}
  `.execute(database);
  if (!rows[0]) throw badInput(`The war "${war}" has no such side`, { column: 'side' });
  return { war_id, side_id: side, side_name: rows[0].name };
}

async function findCampaignId(database: Database, slug: string): Promise<string> {
  const found = await database
    .selectFrom('campaign')
    .select('id')
    .where('slug', '=', slug)
    .executeTakeFirst();
  if (!found) {
    throw badInput(`There is no campaign "${slug}"`, { column: 'slug', problem: 'not_on_map' });
  }
  return found.id;
}

/** When a member came in and went out, which has to be during the war. */
function toStay(war: Dating, joined: MaybeDate, withdrew: MaybeDate) {
  const [first, last] = [
    joined ? toDate(joined) : war.first,
    withdrew ? toDate(withdrew) : war.last,
  ];
  toDays({ ...war, first, last });
  if (first.year < war.first.year || last.year > war.last.year) {
    throw badInput('A member is in the war before it starts, or after it ends');
  }
  const write = (date: HistoricalDate) =>
    toEdtf({ ...war, first: date, last: date, approximate: false });
  return { joined: joined ? write(first) : null, withdrew: withdrew ? write(last) : null };
}

/** A war cannot be part of itself, nor of one of its parts. */
async function requireNotInside(database: Database, war: string, own: string): Promise<void> {
  const { rows } = await sql`
    WITH RECURSIVE larger AS (
      SELECT id, parent_id FROM war WHERE id = ${war}
      UNION SELECT w.id, w.parent_id FROM war w JOIN larger ON w.id = larger.parent_id
    )
    SELECT FROM larger WHERE id = ${own}
  `.execute(database);
  if (rows.length) throw badInput('A war cannot be part of itself');
}

/** A route cannot be part of itself, nor of one that is part of it. */
async function requireNotPart(database: Database, route: string, own: string): Promise<void> {
  const { rows } = await sql`
    WITH RECURSIVE larger AS (
      SELECT id, parent_id FROM route WHERE id = ${route}
      UNION SELECT r.id, r.parent_id FROM route r JOIN larger ON r.id = larger.parent_id
    )
    SELECT FROM larger WHERE id = ${own}
  `.execute(database);
  if (rows.length) throw badInput('A route cannot be part of itself', { column: 'parent' });
}

async function findSiegeId(database: Database, slug: string): Promise<string> {
  const found = await database
    .selectFrom('event')
    .select('id')
    .where('slug', '=', slug)
    .where('kind', '=', 'siege')
    .executeTakeFirst();
  if (!found) {
    throw badInput(`There is no siege "${slug}"`, { column: 'siege', problem: 'not_on_map' });
  }
  return found.id;
}

async function findWarId(database: Database, slug: string, column: string): Promise<string> {
  const found = await database
    .selectFrom('war')
    .select('id')
    .where('slug', '=', slug)
    .executeTakeFirst();
  if (!found) throw badInput(`There is no war "${slug}"`, { column, problem: 'not_on_map' });
  return found.id;
}

const toDate = ({ year, month, day }: DateInput): HistoricalDate => ({
  ...{ year, month: month ?? null, day: day ?? null },
});

function toDays(dating: Dating): string {
  try {
    return toPostgresDays(dating);
  } catch (error) {
    if (error instanceof RangeError) throw badInput(`A date is wrong: ${error.message}`);
    throw error;
  }
}

async function findEventId(database: Database, slug: string, column = 'slug'): Promise<string> {
  const found = await database
    .selectFrom('event')
    .select('id')
    .where('slug', '=', slug)
    .executeTakeFirst();
  if (!found) {
    throw badInput(`There is no event "${slug}"`, { column, problem: 'not_on_map' });
  }
  return found.id;
}

async function findRouteId(database: Database, slug: string, column = 'slug'): Promise<string> {
  const found = await database
    .selectFrom('route')
    .select('id')
    .where('slug', '=', slug)
    .executeTakeFirst();
  if (!found) {
    throw badInput(`There is no route "${slug}"`, { column, problem: 'not_on_map' });
  }
  return found.id;
}

async function findResourceId(database: Database, slug: string): Promise<string> {
  const found = await database
    .selectFrom('resource')
    .select('id')
    .where('slug', '=', slug)
    .executeTakeFirst();
  if (!found) {
    throw badInput(`There is no resource "${slug}"`, { column: 'slug', problem: 'not_on_map' });
  }
  return found.id;
}

async function findPlaceNameId(database: Database, slug: string): Promise<string> {
  const found = await database
    .selectFrom('place_name')
    .select('id')
    .where('slug', '=', slug)
    .executeTakeFirst();
  if (!found) {
    throw badInput(`There is no name "${slug}"`, { column: 'slug', problem: 'not_on_map' });
  }
  return found.id;
}

async function findDisputeId(database: Database, slug: string): Promise<string> {
  const dispute = await database
    .selectFrom('dispute')
    .select('id')
    .where('slug', '=', slug)
    .executeTakeFirst();
  if (!dispute) {
    throw badInput(`There is no dispute "${slug}"`, { column: 'slug', problem: 'not_on_map' });
  }
  return dispute.id;
}

/** A GeoJSON as a geometry without polygons that cross themselves. */
const repaired = (borders: string) => sql`(
  SELECT ST_Multi(ST_CollectionExtract(
    ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(${borders}), 4326)), 3
  )) AS geom
) AS repaired`;
const noLand = () => badInput('The borders do not surround any land', { problem: 'wrong_shape' });

/** From the first borders of a state to the last ones. */
async function lifeOf(database: Database, entity: string, slug: string): Promise<Period> {
  const life = await findLife(database, [entity]);
  if (!life) throw badInput(`"${slug}" has no years on the map`);
  return life;
}

/** From the first one to the last one. Some, such as a group of states, have no years. */
const livesOf = async (database: Database, entities: string[]): Promise<Period> =>
  (await findLife(database, entities)) ?? { from: FIRST_YEAR, to: new Date().getUTCFullYear() };

async function findLife(database: Database, entities: string[]): Promise<Period | null> {
  const { rows } = await sql<Period>`
    SELECT ${years(sql`range_merge(range_agg(valid))`)} FROM (
      SELECT valid FROM map_territory WHERE entity_id = ANY(${entities}::uuid[])
      UNION ALL SELECT valid FROM city WHERE entity_id = ANY(${entities}::uuid[])
    ) AS periods HAVING count(*) > 0
  `.execute(database);
  return rows[0] ? toPeriod(rows[0]) : null;
}

export async function saveStagesChange(
  database: Database,
  viewer: Viewer,
  id: string | null,
  input: StagesChangeInput,
  origin?: Origin,
): Promise<StagesChange> {
  const { slug, source, note } = input;
  const stages = readStages(input.stages);
  const state = await findOwn(database, slug, ['polity']);
  const period = stages.length
    ? {
        from: Math.min(...stages.map(({ from }) => from)),
        to: Math.max(...stages.map(({ to }) => to)),
      }
    : await lifeOf(database, state, slug);
  return save(
    database,
    viewer,
    id,
    'stages',
    { ...period, source, note },
    { ...NOT_NEW, entity_id: state },
    origin,
    async (transaction, changeId, valid) => {
      await transaction
        .insertInto('change_stages')
        .values({ change_id: changeId, valid })
        .onConflict((conflict) => conflict.column('change_id').doUpdateSet({ valid }))
        .execute();
      await transaction.deleteFrom('change_stage').where('change_id', '=', changeId).execute();
      if (!stages.length) return;
      await transaction
        .insertInto('change_stage')
        .values(
          stages.map(({ name, englishName, parent, from, to, description }, position) => ({
            ...{ change_id: changeId, position, parent, name_es: name, name_en: englishName },
            description,
            valid: toPostgresRange(from, to),
          })),
        )
        .execute();
    },
  );
}

/** A colour is a decision of whoever edits the map, so it cites no source. */
const OWN_SOURCE = { title: 'Histograph', locator: '' };

export async function saveColourChange(
  database: Database,
  viewer: Viewer,
  id: string | null,
  { slug, hue, shade, note }: ColourChangeInput,
): Promise<ColourChange> {
  if (hue < 0 || hue > 11 || shade < 0 || shade > 2) {
    throw badInput('"hue" goes from 0 to 11, and "shade" from 0 to 2');
  }
  const entity = { ...NOT_NEW, entity_id: await findId(database, slug, 'polity') };
  const life = await lifeOf(database, entity.entity_id, slug);
  return save(
    database,
    viewer,
    id,
    'colour',
    { ...life, source: OWN_SOURCE, note },
    entity,
    undefined,
    async (transaction, changeId, valid) => {
      const row = { valid, hue, shade };
      await transaction
        .insertInto('change_colour')
        .values({ change_id: changeId, ...row })
        .onConflict((conflict) => conflict.column('change_id').doUpdateSet(row))
        .execute();
    },
  );
}

/** It cites no source either: what a historian calls it is not always what the map needs. */
export async function saveKindChange(
  database: Database,
  viewer: Viewer,
  id: string | null,
  { slug, isRegion, isCulture, note }: KindChangeInput,
): Promise<KindChange> {
  const kind = isRegion ? 'region' : 'polity';
  if (isRegion && isCulture) throw badInput('Only a state can be an archaeological culture');
  const entity = { ...NOT_NEW, entity_id: await findId(database, slug, ['polity', 'region']) };
  const { rows } = await sql<{ kind: string; culture: boolean; whole: boolean }>`
    SELECT kind, is_culture AS culture, EXISTS (
      SELECT FROM map_relation WHERE object_id = e.id AND type = 'part_of'
    ) AS whole
    FROM entity e WHERE id = ${entity.entity_id}
  `.execute(database);
  const now = rows[0];
  const is_culture = isCulture ?? (now?.culture === true && !isRegion);
  if (now?.kind === kind && now.culture === is_culture)
    throw fail('SAME_KIND', `"${slug}" is already a ${kind}`);
  // The map draws an empire as the sum of its parts, and a region is a part itself.
  if (isRegion && now?.whole) throw fail('HAS_PARTS', `"${slug}" is made of others`);
  const life = await lifeOf(database, entity.entity_id, slug);
  return save(
    database,
    viewer,
    id,
    'kind',
    { ...life, source: OWN_SOURCE, note },
    entity,
    undefined,
    async (transaction, changeId, valid) => {
      const row = { valid, kind, is_culture } as const;
      await transaction
        .insertInto('change_kind')
        .values({ change_id: changeId, ...row })
        .onConflict((conflict) => conflict.column('change_id').doUpdateSet(row))
        .execute();
    },
  );
}

export async function saveDescriptionChange(
  database: Database,
  viewer: Viewer,
  id: string | null,
  { slug, source, note, ...input }: DescriptionChangeInput,
): Promise<DescriptionChange> {
  const description = text('description', input.description ?? '', 0, MAX_DESCRIPTION) || null;
  const kinds = ['polity', 'region', 'city', 'site'];
  const entity = { ...NOT_NEW, entity_id: await findId(database, slug, kinds) };
  const life = await lifeOf(database, entity.entity_id, slug);
  return save(
    database,
    viewer,
    id,
    'description',
    { ...life, source, note },
    entity,
    undefined,
    async (transaction, changeId, valid) => {
      const row = { valid, description };
      await transaction
        .insertInto('change_description')
        .values({ change_id: changeId, ...row })
        .onConflict((conflict) => conflict.column('change_id').doUpdateSet(row))
        .execute();
    },
  );
}

export async function saveMergeChange(
  database: Database,
  viewer: Viewer,
  id: string | null,
  { slug, into, source, note }: MergeChangeInput,
  origin?: Origin,
): Promise<MergeChange> {
  const entity = { ...NOT_NEW, entity_id: await findId(database, slug, ['polity', 'region']) };
  const { kind } = await database
    .selectFrom('entity')
    .select('kind')
    .where('id', '=', entity.entity_id)
    .executeTakeFirstOrThrow();
  const into_id = await findId(database, into, kind, 'into');
  if (into_id === entity.entity_id) throw badInput('A merge needs two different entities');
  const life = await lifeOf(database, entity.entity_id, slug);
  return save(
    database,
    viewer,
    id,
    'merge',
    { ...life, source, note },
    entity,
    origin,
    async (transaction, changeId, valid) => {
      const row = { valid, into_id };
      await transaction
        .insertInto('change_merge')
        .values({ change_id: changeId, ...row })
        .onConflict((conflict) => conflict.column('change_id').doUpdateSet(row))
        .execute();
    },
  );
}

/** What a change is about: what is on the map, or the names of what is not there yet. */
interface Subject {
  entity_id: string | null;
  new_name_es: string | null;
  new_name_en: string | null;
  new_wikidata_id: string | null;
  new_description?: string | null;
  new_region?: boolean;
  new_culture?: boolean;
  new_site?: boolean;
}

/** Creates a draft, or replaces the content of one. `write` saves what is particular of its kind. */
async function save<Kind extends Change['kind']>(
  database: Database,
  viewer: Viewer,
  id: string | null,
  kind: Kind,
  input: CommonInput,
  entity: Subject,
  origin: Origin | undefined,
  write: (transaction: Database, changeId: string, valid: string) => Promise<void>,
): Promise<Extract<Change, { kind: Kind }>> {
  if (id && (await requireDraft(database, viewer, id)).kind !== kind) {
    throw badInput('A change cannot become one of another kind');
  }
  const values = {
    ...entity,
    source_title: text('source.title', input.source.title, 1, 300),
    source_url: readUrl(input.source.url, 'source.url', 'sourceUrl'),
    locator: text('source.locator', input.source.locator, 0, 300),
    note: text('note', input.note ?? '', 0, 2000),
  };
  const { from, to } = input;
  const lastYear = new Date().getUTCFullYear();
  if (from < FIRST_YEAR || to > lastYear || to < from) {
    throw badInput(`The years go from ${FIRST_YEAR} to ${lastYear}, in order`, {
      ...{ column: from < FIRST_YEAR ? 'from' : 'to', problem: 'not_a_year' },
    });
  }

  const saved = await inTransaction(database, async (transaction) => {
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
          .values({
            ...{ ...values, author_id: viewer.id },
            ...(origin && {
              api_key_id: origin.apiKeyId,
              idempotency_key: origin.idempotencyKey ?? null,
              batch_id: origin.batch?.id ?? null,
              batch_row: origin.batch?.row ?? null,
            }),
          })
          .returning('id')
          .executeTakeFirst();
    if (!row) throw fail(FORBIDDEN, 'This change is no longer a draft');
    await write(transaction, row.id, toPostgresRange(from, to));
    return row.id;
  });
  const change = await findChange(database, saved);
  if (change?.kind !== kind) throw new Error(`The change ${saved} has disappeared`);
  return change as Extract<Change, { kind: Kind }>;
}

export async function deleteChange(
  database: Database,
  viewer: Viewer,
  id: string,
): Promise<string> {
  if (!canDelete(viewer, await requireDraft(database, viewer, id))) {
    throw fail(FORBIDDEN, 'It has been on the map, so it stays in the history');
  }
  const { rows: used } = await sql`
    SELECT FROM change WHERE entity_id = ${id}
    UNION ALL SELECT FROM change_route_state WHERE entity_id = ${id}
    UNION ALL SELECT FROM change_route_stop WHERE entity_id = ${id}
    LIMIT 1
  `.execute(database);
  if (used.length) throw fail('IN_USE', 'Delete first the other changes to what it adds');
  await database.deleteFrom('change').where('id', '=', id).where('status', '=', 'draft').execute();
  return id;
}

const NOT_NEW = {
  ...{ new_name_es: null, new_name_en: null, new_wikidata_id: null, new_description: null },
};

async function readEntity(
  database: Database,
  slug: Text,
  newEntity: NewEntity,
  kinds: readonly Entity['kind'][],
) {
  if (Boolean(slug) === Boolean(newEntity)) {
    throw badInput('A change needs either what is on the map or something new');
  }
  if (!newEntity) return { ...NOT_NEW, entity_id: await findOwn(database, slug ?? '', kinds) };
  const wikidataId = newEntity.wikidataId?.trim() || null;
  if (wikidataId && !/^Q[1-9]\d*$/.test(wikidataId)) {
    throw badInput('"wikidataId" looks like Q2277', { column: 'wikidataId' });
  }
  return {
    entity_id: null,
    new_name_es: text('name', newEntity.name, 1, 200),
    new_name_en: text('englishName', newEntity.englishName, 1, 200),
    new_wikidata_id: wikidataId,
    new_description: text('description', newEntity.description ?? '', 0, MAX_DESCRIPTION) || null,
  };
}

/** Also what another change adds, by the id of that change, so that a file can bring them together. */
async function findOwn(
  database: Database,
  slug: string,
  kinds: readonly Entity['kind'][],
  column = 'slug',
): Promise<string> {
  if (isId(slug)) {
    const { rows } = await sql<{ kind: Entity['kind'] }>`
      SELECT CASE WHEN y.change_id IS NULL THEN CASE WHEN new_region THEN 'region' ELSE 'polity' END
        ELSE CASE WHEN new_site THEN 'site' ELSE 'city' END END AS kind
      FROM change c
      LEFT JOIN change_territory t ON t.change_id = c.id
      LEFT JOIN change_city y ON y.change_id = c.id
      WHERE c.id = ${slug} AND new_name_es IS NOT NULL AND status IN ('draft', 'review', 'published')
        AND coalesce(t.change_id, y.change_id) IS NOT NULL
    `.execute(database);
    if (rows[0] && kinds.includes(rows[0].kind)) return slug;
  }
  return findId(database, slug, kinds, column);
}

export async function findId(
  database: Database,
  slug: string,
  /** Without them, any of them. */
  kinds?: string | readonly string[],
  column = 'slug',
): Promise<string> {
  const entity = await database
    .selectFrom('entity')
    .select(['id', 'kind'])
    .where('slug', '=', slug)
    .where('status', '=', 'published')
    .executeTakeFirst();
  if (!entity || (kinds && ![kinds].flat().includes(entity.kind)))
    throw badInput(`There is no ${kinds ? [kinds].flat().join(' or ') : 'entity'} "${slug}"`, {
      column,
      problem: 'not_on_map',
    });
  return entity.id;
}

function text(name: string, value: string, min: number, max: number): string {
  const trimmed = value.trim();
  if (trimmed.length < min || trimmed.length > max) {
    throw badInput(`"${name}" needs from ${min} to ${max} characters`, {
      column: { 'source.title': 'sourceTitle', 'source.locator': 'locator' }[name] ?? name,
    });
  }
  return trimmed;
}

function readUrl(value: Text, name = 'source.url', column = name): string | null {
  const url = value?.trim();
  if (!url) return null;
  if (url.length > 2000 || !URL.canParse(url) || !/^https?:$/.test(new URL(url).protocol)) {
    throw badInput(`"${name}" is not a web address`, { column });
  }
  return new URL(url).href;
}
