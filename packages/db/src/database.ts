import {
  type ColumnType,
  type Generated,
  type GeneratedAlways,
  Kysely,
  PostgresDialect,
  sql,
} from 'kysely';
import pg from 'pg';

type Status = 'draft' | 'review' | 'published';

interface ResourceDetails {
  kind: 'video' | 'article' | 'monograph' | 'reconstruction';
  /** In its own language. */
  title: string;
  url: Generated<string | null>;
  authors: Generated<string | null>;
  /** When it was published. */
  year: Generated<number | null>;
  /** ISO 639. */
  language: Generated<string | null>;
  /** The channel, the journal, the publisher or the institution, according to its kind. */
  publisher: Generated<string | null>;
  minutes: Generated<number | null>;
  doi: Generated<string | null>;
  isbn: Generated<string | null>;
  licence: Generated<string | null>;
  /** Its place in its section. */
  position: Generated<number | null>;
  /** The years that it is about. Null for all the ones of its cards. */
  about: Generated<string | null>;
}

/**
 * The tables of packages/db/migrations. A `daterange` and a geometry travel as text, so queries
 * convert them with the functions of PostgreSQL and PostGIS.
 */
/** The six classes of routes, of which `road` is all that is transport, and the rivers. */
export type RouteKind =
  'road' | 'river' | 'trade' | 'military' | 'exploration' | 'migration' | 'cultural';
/** What a leg of a route is like. */
interface LegDetails {
  medium: Generated<'land' | 'sea' | 'river' | 'rail'>;
  certainty: Generated<'known' | 'approximate' | 'supposed'>;
  /** As its line is drawn, or the other way. */
  direction: Generated<'forward' | 'backward' | 'both' | 'none'>;
  /** From 1 to 3. */
  importance: Generated<number>;
  /** In Spanish. The legs with the same one go together. */
  branch: Generated<string | null>;
  stage: Generated<string | null>;
  /** In EDTF, like the next one. Only in a journey. */
  departed: Generated<string | null>;
  arrived: Generated<string | null>;
  /** Nothing for the source of the route. */
  source_title: Generated<string | null>;
  source_url: Generated<string | null>;
  locator: Generated<string | null>;
}
/** What was taken along a route. */
interface RouteGood {
  position: number;
  /** In Spanish. */
  name: string;
  /** From where the route starts to where it ends, or the other way. */
  direction: Generated<'forward' | 'backward' | 'both' | 'none'>;
  /** The position of the only leg that it went along. Null for all of them. */
  leg: number | null;
}
/** How many went along a route, or how much. */
interface RouteFigure {
  position: number;
  quantity: ColumnType<string, number, number>;
  /** In Spanish. */
  unit: string;
  /** Nothing for the source of the route. */
  source_title: string | null;
  source_url: string | null;
  locator: string | null;
}
/** Why the people of a migration left. */
export type MigrationCause = 'climatic' | 'economic' | 'war' | 'forced';
/** How a route happens in time, why, and what it is part of. */
interface JourneyDetails {
  /** The larger route. */
  parent_id: Generated<string | null>;
  war_id: Generated<string | null>;
  causes: Generated<MigrationCause[]>;
  /** False if it was in use for some years. */
  journey: Generated<boolean>;
  /** The one of the dates of its legs and its stops. */
  calendar: Generated<'julian' | 'gregorian'>;
}
/** Who took part in a route: a state, or someone by their name. */
interface RouteParticipant {
  position: number;
  entity_id: string | null;
  /** In Spanish. */
  name: Generated<string | null>;
  role: Generated<'controlled' | 'built' | 'promoted' | 'travelled' | 'suffered' | null>;
}
/** A city or a site of the map, or a place with its name. */
interface RouteStop {
  position: number;
  role: 'origin' | 'stop' | 'destination';
  entity_id: string | null;
  /** In Spanish. */
  name: string | null;
  location: string | null;
  /** In EDTF. */
  dated: string | null;
}

export interface Schema {
  source: {
    id: string;
    code: string;
    title: string;
    version: string;
    url: string;
    license: string;
    attribution: string;
    /** The change that cites it, if it does not come from an import. */
    change_id: Generated<string | null>;
  };
  import_batch: {
    id: Generated<string>;
    source_id: string;
    checksum: string;
    imported_at: Generated<Date>;
  };
  entity: {
    id: string;
    kind: string;
    slug: string;
    wikidata_id: string | null;
    status: Status | 'merged';
    /** The one that has its years on the map now. */
    merged_into: Generated<string | null>;
    hue: Generated<number>;
    shade: Generated<number>;
    /** Whatever it was called each year. Null if its last name is enough. */
    general_name_es: Generated<string | null>;
    general_name_en: Generated<string | null>;
    /** Its name and its borders come from its remains. Only of a state. */
    is_culture: Generated<boolean>;
    /** In Spanish. */
    description: Generated<string | null>;
    change_id: Generated<string | null>;
  };
  name_version: {
    entity_id: string;
    lang: string;
    name: string;
    valid: Generated<string>;
    change_id: Generated<string | null>;
    layer: Generated<string>;
    shown: Generated<string>;
  };
  /** A view: the names that show. The same one can be there in several periods. */
  entity_name: {
    entity_id: GeneratedAlways<string>;
    lang: GeneratedAlways<string>;
    name: GeneratedAlways<string>;
    valid: GeneratedAlways<string>;
  };
  general_name_version: {
    entity_id: string;
    layer: string;
    name_es: string | null;
    name_en: string | null;
    change_id: string;
  };
  /** Empty for what nobody has given another colour. */
  colour_version: {
    entity_id: string;
    layer: string;
    hue: number;
    shade: number;
    change_id: string | null;
  };
  /** The same, for what nobody has turned into a state or a region. */
  kind_version: {
    entity_id: string;
    layer: string;
    kind: 'polity' | 'region';
    is_culture: Generated<boolean>;
    change_id: string | null;
  };
  /** Empty for what nobody has described. */
  description_version: {
    entity_id: string;
    layer: string;
    /** Null in the one that takes it away. */
    description: string | null;
    change_id: string;
  };
  territory_version: {
    id: Generated<string>;
    entity_id: string;
    /** The map shows `main`. */
    hypothesis: Generated<string>;
    valid: string;
    date_precision: 'day' | 'month' | 'year' | 'decade' | 'century' | null;
    geom: string;
    area_km2: GeneratedAlways<number>;
    border_precision: 'approximate' | 'moderate' | 'legal';
    composed: Generated<boolean>;
    status: Status;
    import_batch_id: string | null;
    change_id: Generated<string | null>;
    /** The order in which the changes were applied. What was imported is under all of them. */
    layer: Generated<string>;
    /** The years of `valid` that no later version covers. */
    shown: Generated<string>;
  };
  /** A view: the published territories, each with the realm it belongs to. */
  map_territory: {
    id: GeneratedAlways<string>;
    entity_id: GeneratedAlways<string>;
    realm_id: GeneratedAlways<string | null>;
    valid: GeneratedAlways<string>;
    geom: GeneratedAlways<string>;
    area_km2: GeneratedAlways<number>;
    composed: GeneratedAlways<boolean>;
    border_precision: GeneratedAlways<'approximate' | 'moderate' | 'legal'>;
    /** The state whose colour it takes: its own, or the one that holds the region. */
    painted_as: GeneratedAlways<string>;
  };
  city_version: {
    id: Generated<string>;
    entity_id: string;
    location: string;
    valid: string;
    since: 'founded' | 'recorded' | 'occupied' | 'person' | 'capital';
    prominence: number;
    import_batch_id: string | null;
    change_id: Generated<string | null>;
    layer: Generated<string>;
    /** The one that counts: each city has one. */
    current: Generated<boolean>;
  };
  /** A view: the current version of each city. */
  city: {
    entity_id: GeneratedAlways<string>;
    version_id: GeneratedAlways<string>;
    location: GeneratedAlways<string>;
    valid: GeneratedAlways<string>;
    since: GeneratedAlways<'founded' | 'recorded' | 'occupied' | 'person' | 'capital'>;
    prominence: GeneratedAlways<number>;
  };
  dispute_version: {
    id: string;
    dispute_id: string;
    slug: string;
    name_es: string;
    name_en: string;
    valid: string;
    geom: string;
    /** Where the dates and the parties of an imported one are explained. */
    reference_url: string | null;
    change_id: Generated<string | null>;
    layer: Generated<string>;
    /** The one that counts: each dispute has one. */
    current: Generated<boolean>;
    /** False when it says that there was no dispute. */
    holds: Generated<boolean>;
  };
  /** A view: the current version of each dispute. */
  dispute: {
    id: GeneratedAlways<string>;
    version_id: GeneratedAlways<string>;
    slug: GeneratedAlways<string>;
    name_es: GeneratedAlways<string>;
    name_en: GeneratedAlways<string>;
    valid: GeneratedAlways<string>;
    geom: GeneratedAlways<string>;
    reference_url: GeneratedAlways<string | null>;
  };
  dispute_party: {
    version_id: string;
    role: 'controls' | 'claims';
    position: number;
    name: string;
    entity_id: string | null;
    valid: string;
  };
  /** The name of a place or of a people, which is not an entity. */
  place_name_version: {
    id: string;
    place_name_id: string;
    slug: string;
    kind: 'toponym' | 'ethnonym';
    name_es: string;
    name_en: string | null;
    valid: string;
    location: string;
    used_by_id: string;
    /** The city or the region that it refers to, if it is known. */
    refers_to_id: string | null;
    change_id: string;
    layer: string;
    /** The one that counts: each name has one. */
    current: boolean;
    /** False when it says that the name was never there. */
    holds: boolean;
  };
  /** A view: the current version of each name. */
  place_name: {
    id: GeneratedAlways<string>;
    version_id: GeneratedAlways<string>;
    slug: GeneratedAlways<string>;
    kind: GeneratedAlways<'toponym' | 'ethnonym'>;
    name_es: GeneratedAlways<string>;
    name_en: GeneratedAlways<string | null>;
    valid: GeneratedAlways<string>;
    location: GeneratedAlways<string>;
    used_by_id: GeneratedAlways<string>;
    refers_to_id: GeneratedAlways<string | null>;
  };
  /** A route or a river, which is not an entity. */
  route_version: JourneyDetails & {
    id: string;
    route_id: string;
    slug: string;
    kind: RouteKind;
    name_es: string;
    name_en: string | null;
    valid: string;
    change_id: string;
    layer: string;
    /** The one that counts: each route has one. */
    current: boolean;
    /** False when it says that the route was never there. */
    holds: boolean;
    /** In Spanish. */
    description: string | null;
    /** The first of its goods, for the programs of before them. */
    resource: string | null;
    subtype: string | null;
    other_kinds: Generated<RouteKind[]>;
  };
  /** What a route of a class can be. Administrators add the ones that are missing. */
  route_subtype: { code: string; kind: RouteKind; name: string; custom: Generated<boolean> };
  /** A view: the current version of each route. */
  route: {
    id: GeneratedAlways<string>;
    version_id: GeneratedAlways<string>;
    slug: GeneratedAlways<string>;
    kind: GeneratedAlways<RouteKind>;
    name_es: GeneratedAlways<string>;
    name_en: GeneratedAlways<string | null>;
    valid: GeneratedAlways<string>;
    description: GeneratedAlways<string | null>;
    resource: GeneratedAlways<string | null>;
    subtype: GeneratedAlways<string | null>;
    subtype_name: GeneratedAlways<string | null>;
    other_kinds: GeneratedAlways<RouteKind[]>;
    journey: GeneratedAlways<boolean>;
    calendar: GeneratedAlways<'julian' | 'gregorian'>;
    parent_id: GeneratedAlways<string | null>;
    war_id: GeneratedAlways<string | null>;
    causes: GeneratedAlways<MigrationCause[]>;
  };
  route_leg: LegDetails & { version_id: string; position: number; geom: string; valid: string };
  route_state: RouteParticipant & { version_id: string; valid: string };
  route_stop: RouteStop & { version_id: string };
  route_good: RouteGood & { version_id: string };
  route_figure: RouteFigure & { version_id: string; valid: string };
  /** A video, an article, a monograph or a 3D reconstruction, which is not an entity. */
  resource_version: ResourceDetails & {
    id: string;
    resource_id: string;
    slug: string;
    layer: string;
    /** The one that counts: each resource has one. */
    current: boolean;
    /** False when it says that no card has it. */
    holds: boolean;
    change_id: string;
  };
  /** The cards that have it. */
  resource_entity: { version_id: string; position: number; entity_id: string };
  /** A view: the current version of each resource. */
  resource: {
    [Column in keyof ResourceDetails | 'id' | 'version_id' | 'slug']: GeneratedAlways<
      Column extends keyof ResourceDetails ? ResourceDetails[Column] : string
    >;
  };
  /** What happened in a place on a date, which is not an entity. */
  event_version: {
    id: string;
    event_id: string;
    slug: string;
    kind: 'battle' | 'siege' | 'treaty' | 'other';
    name_es: string;
    name_en: string | null;
    valid: string;
    /** The date as its source gives it, in EDTF. */
    dated: string;
    /** The one of the source. */
    calendar: 'julian' | 'gregorian';
    location: string;
    place_id: string | null;
    result: string | null;
    /** The `war_id` of a war, which may no longer be on the map. */
    war_id: string | null;
    /** How a battle was fought. */
    forms: Generated<('land' | 'naval' | 'air' | 'bombardment')[]>;
    /** The `event_id` of the siege that a battle was part of. It may no longer be on the map. */
    siege_id: string | null;
    change_id: string;
    layer: string;
    /** The one that counts: each event has one. */
    current: boolean;
    /** False when it says that it never happened. */
    holds: boolean;
  };
  event_party: {
    version_id: string;
    position: number;
    role: 'attacker' | 'defender' | 'signatory' | 'mediator' | 'other';
    name: string;
    entity_id: string | null;
    leaders: string | null;
    won: boolean;
  };
  /** A view: the current version of each event. */
  event: {
    id: GeneratedAlways<string>;
    version_id: GeneratedAlways<string>;
    slug: GeneratedAlways<string>;
    kind: GeneratedAlways<'battle' | 'siege' | 'treaty' | 'other'>;
    name_es: GeneratedAlways<string>;
    name_en: GeneratedAlways<string | null>;
    valid: GeneratedAlways<string>;
    dated: GeneratedAlways<string>;
    calendar: GeneratedAlways<'julian' | 'gregorian'>;
    location: GeneratedAlways<string>;
    place_id: GeneratedAlways<string | null>;
    result: GeneratedAlways<string | null>;
    war_id: GeneratedAlways<string | null>;
    forms: GeneratedAlways<('land' | 'naval' | 'air' | 'bombardment')[]>;
    siege_id: GeneratedAlways<string | null>;
  };
  /** A conflict that lasts for a time, which is not an entity. */
  war_version: {
    id: string;
    war_id: string;
    slug: string;
    kind: 'war' | 'civil_war' | 'revolt' | 'other';
    name_es: string;
    name_en: string | null;
    valid: string;
    /** The date as its source gives it, in EDTF. */
    dated: string;
    /** The one of the source. */
    calendar: 'julian' | 'gregorian';
    /** The larger war that it is part of, which may no longer be on the map. */
    parent_id: string | null;
    result: string | null;
    change_id: string;
    layer: string;
    /** The one that counts: each war has one. */
    current: boolean;
    /** False when it says that it never happened. */
    holds: boolean;
  };
  war_side: {
    version_id: string;
    position: number;
    /** The same one in all the versions of the war. */
    side_id: string;
    name: string;
    won: boolean;
  };
  war_member: {
    version_id: string;
    side: number;
    position: number;
    name: string;
    entity_id: string | null;
    joined: string | null;
    withdrew: string | null;
  };
  /** A view: the current version of each war. */
  war: {
    id: GeneratedAlways<string>;
    version_id: GeneratedAlways<string>;
    slug: GeneratedAlways<string>;
    kind: GeneratedAlways<'war' | 'civil_war' | 'revolt' | 'other'>;
    name_es: GeneratedAlways<string>;
    name_en: GeneratedAlways<string | null>;
    valid: GeneratedAlways<string>;
    dated: GeneratedAlways<string>;
    calendar: GeneratedAlways<'julian' | 'gregorian'>;
    parent_id: GeneratedAlways<string | null>;
    result: GeneratedAlways<string | null>;
  };
  /** The way of an army of one side of a war, which is not an entity. */
  campaign_version: {
    id: string;
    campaign_id: string;
    slug: string;
    name_es: string;
    name_en: string | null;
    valid: string;
    /** The date as its source gives it, in EDTF. */
    dated: string;
    /** The one of the source. */
    calendar: 'julian' | 'gregorian';
    /** The `war_id` and the `side_id` of its side, which may no longer be on the map. */
    war_id: string | null;
    side_id: string | null;
    side_name: string;
    leaders: string | null;
    result: string | null;
    change_id: string;
    layer: string;
    /** The one that counts: each campaign has one. */
    current: boolean;
    /** False when it says that it never happened. */
    holds: boolean;
  };
  campaign_movement: {
    version_id: string;
    position: number;
    medium: LegDetails['medium'];
    name: string | null;
    geom: string;
    /** In EDTF, like the next one. */
    departed: string;
    arrived: string;
    source_title: string;
    source_url: string | null;
    locator: string;
  };
  campaign_event: { version_id: string; event_id: string };
  /** A view: the current version of each campaign. */
  campaign: {
    id: GeneratedAlways<string>;
    version_id: GeneratedAlways<string>;
    slug: GeneratedAlways<string>;
    name_es: GeneratedAlways<string>;
    name_en: GeneratedAlways<string | null>;
    valid: GeneratedAlways<string>;
    dated: GeneratedAlways<string>;
    calendar: GeneratedAlways<'julian' | 'gregorian'>;
    war_id: GeneratedAlways<string | null>;
    side_id: GeneratedAlways<string | null>;
    side_name: GeneratedAlways<string>;
    leaders: GeneratedAlways<string | null>;
    result: GeneratedAlways<string | null>;
  };
  relation_type: {
    code: string;
    subject_kind: string;
    object_kind: string;
    name: string;
    inverse: string;
    both_ways: Generated<boolean>;
    custom: Generated<boolean>;
    /** Whether a region can also be its subject, instead of a state. */
    regions: Generated<boolean>;
    /** Whether a site can also be its subject, instead of a city. */
    sites: Generated<boolean>;
  };
  entity_relation: {
    id: Generated<string>;
    subject_id: string;
    object_id: string;
    type: string;
    valid: string;
    attributes: Generated<unknown>;
    import_batch_id: string | null;
    change_id: Generated<string | null>;
    layer: Generated<string>;
    shown: Generated<string>;
    /** False when it says that the relation did not exist. */
    holds: Generated<boolean>;
  };
  /** A view: the relations that the map shows. The same row can be there in several periods. */
  map_relation: {
    id: GeneratedAlways<string>;
    subject_id: GeneratedAlways<string>;
    object_id: GeneratedAlways<string>;
    type: GeneratedAlways<string>;
    valid: GeneratedAlways<string>;
    attributes: GeneratedAlways<unknown>;
  };
  citation: {
    source_id: string;
    territory_version_id: string | null;
    entity_relation_id: string | null;
    city_version_id: string | null;
    dispute_version_id: string | null;
    place_name_version_id: string | null;
    route_version_id: string | null;
    event_version_id: string | null;
    war_version_id: string | null;
    campaign_version_id: string | null;
    locator: string;
  };
  member: {
    id: Generated<string>;
    name: string;
    email: string;
    role: 'reader' | 'editor' | 'admin';
    active: Generated<boolean>;
    created_at: Generated<Date>;
    updated_at: Generated<Date>;
  };
  change: {
    id: Generated<string>;
    status: Generated<Status | 'rejected' | 'undone'>;
    author_id: string;
    api_key_id: Generated<string | null>;
    idempotency_key: Generated<string | null>;
    batch_id: Generated<string | null>;
    batch_row: Generated<number | null>;
    entity_id: string | null;
    /** Whether the new entity is a region, and not a state. */
    new_region: Generated<boolean>;
    new_site: Generated<boolean>;
    new_culture: Generated<boolean>;
    new_description: Generated<string | null>;
    new_name_es: string | null;
    new_name_en: string | null;
    new_wikidata_id: string | null;
    source_title: string;
    source_url: string | null;
    locator: string;
    note: Generated<string>;
    created_at: Generated<Date>;
    updated_at: Generated<Date>;
    published_at: Generated<Date | null>;
    applied_at: Generated<Date | null>;
    problem: Generated<'no_land' | 'no_entity' | 'no_years' | 'failed' | null>;
  };
  api_key: {
    id: Generated<string>;
    name: string;
    hash: string;
    member_id: string;
    can_publish: boolean;
    expires_at: Date;
    revoked_at: Generated<Date | null>;
    last_used_at: Generated<Date | null>;
    created_at: Generated<Date>;
  };
  change_batch: {
    id: Generated<string>;
    name: string;
    format: 'geojson' | 'csv' | 'transfer' | 'merge';
    content: Buffer | null;
    status: Generated<'waiting' | 'done' | 'failed'>;
    errors: Generated<string>;
    member_id: string;
    api_key_id: string | null;
    idempotency_key: string | null;
    created_at: Generated<Date>;
  };
  change_event: {
    id: GeneratedAlways<string>;
    change_id: string;
    member_id: string;
    step: 'submit' | 'reopen' | 'reject' | 'publish' | 'undo';
    note: Generated<string>;
    created_at: Generated<Date>;
  };
  /** One row: what the files of the map do not have yet. */
  map_update: {
    single: Generated<boolean>;
    pending: boolean;
    years: string;
    /** Until the sources have been imported whole, nothing goes on top of them. */
    imported_at: Date | null;
  };
  change_territory: {
    change_id: string;
    valid: string;
    geom: string;
    area_km2: GeneratedAlways<number>;
    border_precision: 'approximate' | 'moderate' | 'legal';
    /** The outline of an empire. Its members have the land. */
    composed: Generated<boolean>;
  };
  change_merge: {
    change_id: string;
    valid: string;
    into_id: string;
  };
  change_city: {
    change_id: string;
    valid: string;
    location: string;
    since: 'founded' | 'recorded' | 'occupied' | 'person' | 'capital';
  };
  change_relation: {
    change_id: string;
    type: string;
    object_id: string;
    valid: string;
    holds: boolean;
  };
  change_name: {
    change_id: string;
    valid: string;
    name_es: string | null;
    name_en: string | null;
    is_general: Generated<boolean>;
  };
  stage_version: {
    id: string;
    entity_id: string;
    layer: string;
    /** The one that counts: each state has one at most. */
    current: boolean;
    change_id: string;
  };
  stage: {
    version_id: string;
    position: number;
    parent: number | null;
    name_es: string;
    name_en: string;
    valid: string;
    source_id: string;
    locator: string;
    description: Generated<string | null>;
  };
  change_stages: { change_id: string; valid: string };
  change_stage: {
    change_id: string;
    position: number;
    parent: number | null;
    name_es: string;
    name_en: string;
    valid: string;
    description: Generated<string | null>;
  };
  change_dispute: {
    change_id: string;
    name_es: string;
    name_en: string;
    valid: string;
    geom: string;
    holds: boolean;
  };
  change_dispute_party: {
    change_id: string;
    position: number;
    role: 'controls' | 'claims';
    name: string;
    entity_id: string | null;
    /** Null for all the years of the dispute. */
    valid: string | null;
  };
  change_place_name: {
    change_id: string;
    kind: 'toponym' | 'ethnonym';
    name_es: string;
    name_en: string | null;
    valid: string;
    location: string;
    used_by_id: string;
    refers_to_id: string | null;
    holds: boolean;
  };
  change_route: JourneyDetails & {
    change_id: string;
    kind: RouteKind;
    name_es: string;
    name_en: string | null;
    valid: string;
    holds: boolean;
    description: string | null;
    resource: string | null;
    subtype: string | null;
    other_kinds: Generated<RouteKind[]>;
  };
  /** The years are null for all the ones of the route, here and in its states. */
  change_route_leg: LegDetails & {
    change_id: string;
    position: number;
    geom: string;
    valid: string | null;
  };
  change_route_state: RouteParticipant & { change_id: string; valid: string | null };
  change_route_stop: RouteStop & { change_id: string };
  change_route_good: RouteGood & { change_id: string };
  change_route_figure: RouteFigure & { change_id: string; valid: string | null };
  change_resource: ResourceDetails & {
    change_id: string;
    /** The years that it is about or, without them, the ones of its cards. */
    valid: string;
    holds: boolean;
  };
  change_resource_entity: { change_id: string; position: number; entity_id: string };
  /** Not to be taken for `change_event`, the history of a change. */
  change_dated_event: {
    change_id: string;
    kind: 'battle' | 'siege' | 'treaty' | 'other';
    name_es: string;
    name_en: string | null;
    valid: string;
    dated: string;
    calendar: 'julian' | 'gregorian';
    location: string;
    place_id: string | null;
    result: string | null;
    war_id: string | null;
    forms: Generated<('land' | 'naval' | 'air' | 'bombardment')[]>;
    siege_id: string | null;
    holds: boolean;
  };
  change_dated_event_party: {
    change_id: string;
    position: number;
    role: 'attacker' | 'defender' | 'signatory' | 'mediator' | 'other';
    name: string;
    entity_id: string | null;
    leaders: string | null;
    won: boolean;
  };
  change_war: {
    change_id: string;
    kind: 'war' | 'civil_war' | 'revolt' | 'other';
    name_es: string;
    name_en: string | null;
    valid: string;
    dated: string;
    calendar: 'julian' | 'gregorian';
    parent_id: string | null;
    result: string | null;
    holds: boolean;
  };
  change_war_side: {
    change_id: string;
    position: number;
    side_id: string;
    name: string;
    won: boolean;
  };
  change_war_member: {
    change_id: string;
    side: number;
    position: number;
    name: string;
    entity_id: string | null;
    joined: string | null;
    withdrew: string | null;
  };
  change_campaign: {
    change_id: string;
    name_es: string;
    name_en: string | null;
    valid: string;
    dated: string;
    calendar: 'julian' | 'gregorian';
    war_id: string | null;
    side_id: string | null;
    side_name: string;
    leaders: string | null;
    result: string | null;
    holds: boolean;
  };
  change_campaign_movement: {
    change_id: string;
    position: number;
    medium: LegDetails['medium'];
    name: string | null;
    geom: string;
    departed: string;
    arrived: string;
    /** Nothing for the source of the change. */
    source_title: string | null;
    source_url: string | null;
    locator: string | null;
  };
  change_campaign_event: { change_id: string; event_id: string };
  change_kind: {
    change_id: string;
    valid: string;
    kind: 'polity' | 'region';
    is_culture: Generated<boolean>;
  };
  change_description: { change_id: string; valid: string; description: string | null };
  change_colour: { change_id: string; valid: string; hue: number; shade: number };
  /** Better Auth writes this table and the next one. */
  member_session: { id: Generated<string>; member_id: string; expires_at: Date };
  member_link: { id: Generated<string>; value: string; expires_at: Date };
}
export type Database = Kysely<Schema>;

/** Connects on the first query, so creating it never fails. */
export function createDatabase(connectionString: string): Database {
  const pool = new pg.Pool({ connectionString, connectionTimeoutMillis: 3000 });
  // Without a listener, losing an idle connection would stop the process.
  pool.on('error', (error) => console.error('Idle database connection lost', error));
  return new Kysely<Schema>({ dialect: new PostgresDialect({ pool }) });
}

/** Fails if the database does not answer or lacks PostGIS. */
export async function checkDatabase(database: Database): Promise<void> {
  await sql`SELECT postgis_lib_version()`.execute(database);
}
