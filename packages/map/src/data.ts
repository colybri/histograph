import type { Calendar, Dating, HistoricalDate, Span } from '@histograph/domain';

/** Mirrors what the worker publishes in apps/worker/src/tiles. Years are astronomical. */
export interface Epoch {
  from: number;
  to: number;
  /** Null where there is no data for any of its years. */
  files: { tiles: string; index: string } | null;
}

export interface Manifest {
  base: string;
  cities: string;
  disputes: string;
  /** Missing in a map published before there were any, like the next one. */
  sites?: string;
  toponyms?: string;
  ethnonyms?: string;
  routes?: string;
  events?: string;
  wars?: string;
  campaigns?: string;
  epochs: Epoch[];
  sources: { title: string; url: string; license: string; attribution: string }[];
}

/** Published apart, and it can be missing: the map also works without it. */
export interface Relief {
  tiles: string;
  maxZoom: number;
  source: { title: string; url: string; license: string; attribution: string };
}

/** The ground of the battles and the sieges. It arrives a little after them. */
export interface Terrain {
  minZoom: number;
  maxZoom: number;
  source: { title: string; url: string; license: string; attribution: string };
  /** By the point of the event. Null where it is flat or open sea, so there is nothing to see. */
  places: Record<string, Ground | null>;
}
export interface Ground {
  tiles: string;
  /** In metres. */
  low: number;
  high: number;
  sea: boolean;
}

interface EpochIndex {
  entities: [slug: string, name: string][];
  territories: [
    id: number,
    from: number,
    to: number,
    entity: number,
    realm: number,
    composed: 0 | 1,
    areaKm2: number,
    longitude: number,
    latitude: number,
    radius: number,
    region?: 1,
  ][];
}

export interface Territory {
  /** The id of its shape in the tiles of its epoch. */
  id: number;
  from: number;
  to: number;
  slug: string;
  name: string;
  /** Name of the empire that it is part of, or of the state of a region. */
  realm: string | null;
  realmSlug: string | null;
  /** Its address, or the one of the empire when it is the heart of one with the same name. */
  cardSlug: string;
  /** Not a state, but a part of one or more over time, with its own borders. */
  region: boolean;
  /** It is the sum of others, which the map draws instead. */
  composed: boolean;
  areaKm2: number;
  /** Where its name fits best, and the radius of the free circle there, in world widths. */
  center: [longitude: number, latitude: number];
  radius: number;
}

type CityIndex = [
  slug: string,
  name: string,
  longitude: number,
  latitude: number,
  from: number,
  to: number,
  prominence: number,
  capital: number[],
][];

/** Each one has its own layer. */
export type PlaceKind = 'cities' | 'sites';

/** A city, or a site with remains, while it has one name. */
export interface City {
  kind: PlaceKind;
  id: number;
  slug: string;
  name: string;
  point: [longitude: number, latitude: number];
  from: number;
  to: number;
  prominence: number;
  /** The years in which it is a capital, both included. */
  capital: [from: number, to: number][];
}

/** Land that several parties claim. The map shows it over the borders, without taking sides. */
export interface Dispute {
  slug: string;
  name: string;
  from: number;
  to: number;
  /** Where its dates and its parties are explained, or the address of `source`. */
  reference: string | null;
  /** The title of the source of all of it, once someone has edited it. */
  source?: string | null;
  parties: Party[];
}

export interface Party {
  role: 'controls' | 'claims';
  name: string;
  /** Its address on the map, or null if it is not a state there. */
  state: string | null;
  from: number;
  to: number;
}

/** How a place or a people was called, in an approximate point. */
export interface PlaceName {
  slug: string;
  name: string;
  point: [longitude: number, latitude: number];
  from: number;
  to: number;
  /** The state that used it. */
  usedBy: { slug: string; name: string };
  /** The city or the region that it refers to, if it is known. */
  refersTo: { slug: string; name: string; kind: 'city' | 'region' } | null;
  source: string;
  reference: string | null;
}
/** Each one has its own layer. */
export type PlaceNameKind = 'toponyms' | 'ethnonyms';

/** A route of one of the six classes, or a river. */
export interface Route {
  slug: string;
  name: string;
  /** The one that gives it its colour. */
  kind: RouteKind;
  /** What it is inside its class. */
  subtype: string | null;
  /** It also shows with their layers. */
  otherKinds: RouteKind[];
  /** Not in the files of before it existed. */
  description?: string | null;
  /** Only in the files of before the goods: the main thing that was taken along it. */
  resource?: string | null;
  /** What was taken along it. */
  goods: RouteGood[];
  figures: { quantity: number; unit: string; from: number; to: number; source: Leg['source'] }[];
  /** The address of the larger one that it is part of. */
  parent: string | null;
  war: { slug: string; name: string } | null;
  /** Why the people of a migration left. */
  causes: ('climatic' | 'economic' | 'war' | 'forced')[];
  from: number;
  to: number;
  /** Whether it advances, like a voyage, instead of being in use for some years. */
  journey: boolean;
  /** Of the dates of its legs and its stops. */
  calendar: Calendar;
  /** Lines with their own years. */
  legs: Leg[];
  /** Who had it, made it or suffered it. */
  states: RouteParticipant[];
  /** In order. */
  stops: RouteStop[];
  source: string;
  reference: string | null;
}
export type RouteClass = 'trade' | 'military' | 'exploration' | 'migration' | 'cultural' | 'road';
export type RouteKind = RouteClass | 'river';
export interface Leg {
  line: [longitude: number, latitude: number][];
  from: number;
  to: number;
  medium: 'land' | 'sea' | 'river' | 'rail';
  certainty: 'known' | 'approximate' | 'supposed';
  /** As its line goes, or the other way. */
  direction: 'forward' | 'backward' | 'both' | 'none';
  /** From 1 to 3. */
  importance: number;
  /** The legs with the same one go together. */
  branch: string | null;
  stage: string | null;
  /** Only in a journey, with the days in which it is drawn, counted as `daysOf` does. */
  trip: (Span & { departed: HistoricalDate; arrived: HistoricalDate }) | null;
  /** Its own, or null for the one of the route. */
  source: { title: string; url: string | null; locator: string } | null;
}
export interface RouteGood {
  name: string;
  /** From where the route starts to where it ends, or the other way. */
  direction: Leg['direction'];
  /** Its place in `legs`, if it only went along one. */
  leg: number | null;
}
export interface RouteParticipant {
  /** Null if it is not a state of the map. */
  slug: string | null;
  name: string;
  role: 'controlled' | 'built' | 'promoted' | 'travelled' | 'suffered' | null;
  from: number;
  to: number;
}
export interface RouteStop {
  role: 'origin' | 'stop' | 'destination';
  /** Of its city or its site, if it is one of the map. */
  slug: string | null;
  isSite: boolean;
  name: string;
  point: [longitude: number, latitude: number];
  date: HistoricalDate | null;
}
/** What the files of before the classes, the journeys or the goods do not say. */
const OLD_ROUTE = {
  ...{ subtype: null, journey: false, calendar: 'gregorian', parent: null, war: null },
} as const;
const OLD_LEG = {
  ...{ medium: 'land', certainty: 'approximate', direction: 'none', importance: 2 },
  ...{ branch: null, stage: null, trip: null, source: null },
} as const;

/** What happened in an approximate point, on a date as exact as its source. */
export interface HistoricalEvent extends Dating {
  slug: string;
  name: string;
  kind: EventKind;
  /** How a battle was fought. */
  forms: ('land' | 'naval' | 'air' | 'bombardment')[];
  point: [longitude: number, latitude: number];
  /** The years of its dates. */
  from: number;
  to: number;
  /** The city where it happened. */
  place: { slug: string; name: string } | null;
  result: string | null;
  /** The address of its war. */
  war: string | null;
  /** The address of the siege that a battle was part of. */
  siege: string | null;
  parties: EventParty[];
  source: string;
  reference: string | null;
}
export type EventKind = 'battle' | 'siege' | 'treaty' | 'other';

export interface EventParty {
  role: 'attacker' | 'defender' | 'signatory' | 'mediator' | 'other';
  name: string;
  /** The address of its state or its region, or null if it is not on the map. */
  state: string | null;
  leaders: string | null;
  won: boolean;
}

/** A conflict that lasts for a time, and can be part of a larger one. */
export interface War extends Dating {
  slug: string;
  name: string;
  kind: 'war' | 'civil_war' | 'revolt' | 'other';
  /** The years of its dates. */
  from: number;
  to: number;
  /** The address of the larger one. */
  parent: string | null;
  result: string | null;
  sides: { name: string; won: boolean; members: WarMember[] }[];
  source: string;
  reference: string | null;
}
export interface WarMember {
  name: string;
  /** The address of its state or its region, or null if it is not on the map. */
  state: string | null;
  /** Null if it was there from the start, or until the end. */
  joined: HistoricalDate | null;
  withdrew: HistoricalDate | null;
  /** The years that it was in. */
  from: number;
  to: number;
}

/** The way of an army of one side of a war, one movement after the other. */
export interface Campaign extends Dating {
  slug: string;
  name: string;
  /** The years of its dates. */
  from: number;
  to: number;
  /** The address of its war, and which of its sides it is of, counting from 1. */
  war: string | null;
  side: number | null;
  /** Whose army it was. */
  sideName: string;
  leaders: string | null;
  result: string | null;
  /** The addresses of its battles and its other events. */
  events: string[];
  movements: CampaignMovement[];
  source: string;
  reference: string | null;
}
/** With the days in which it is drawn, counted as `daysOf` does. */
export interface CampaignMovement extends Span {
  name: string | null;
  /** In the direction of the army. */
  line: [longitude: number, latitude: number][];
  /** Not in the files of before it existed. */
  medium?: Leg['medium'];
  departed: HistoricalDate;
  arrived: HistoricalDate;
  source: string;
  reference: string | null;
  locator: string;
}

export interface Disputes {
  type: 'FeatureCollection';
  features: {
    type: 'Feature';
    id: number;
    geometry: { type: 'MultiPolygon'; coordinates: [number, number][][][] };
    properties: Dispute;
  }[];
}

export const readCities = (index: CityIndex, kind: PlaceKind = 'cities'): City[] =>
  index.map(([slug, name, longitude, latitude, from, to, prominence, years], id) => ({
    ...{ kind, id, slug, name, point: [longitude, latitude], from, to, prominence },
    capital: years.flatMap((year, i) => (i % 2 ? [] : [[year, years[i + 1] ?? year]])),
  }));

/** The realms are there with any of their names. `territoriesIn` says the one of a year. */
export function readIndex({ entities, territories }: EpochIndex): Territory[] {
  return territories.map(
    ([id, from, to, entity, realm, composed, areaKm2, longitude, latitude, radius, region]) => {
      const [slug, name] = entities[entity] ?? ['', ''];
      return {
        id,
        from,
        to,
        slug,
        name,
        realm: entities[realm]?.[1] ?? null,
        realmSlug: entities[realm]?.[0] ?? null,
        region: region === 1,
        cardSlug: slug,
        composed: composed === 1,
        areaKm2,
        center: [longitude, latitude],
        radius,
      };
    },
  );
}

export const inYear = <T extends { from: number; to: number }>(all: readonly T[], year: number) =>
  all.filter(({ from, to }) => from <= year && to >= year);

/** The ones of a year, with what depends on the others: how their realm is called, and its heart. */
export function territoriesIn(all: readonly Territory[], year: number): Territory[] {
  const shown = inYear(all, year);
  const bySlug = new Map(shown.map((territory) => [territory.slug, territory]));
  return shown.map((territory) => {
    const { slug, name, region, realmSlug } = territory;
    const state = realmSlug === null ? undefined : bySlug.get(realmSlug);
    // A region called like its state is its heart only if the state is the sum of its members.
    const isHeart = state?.name === name && (!region || state.composed);
    return {
      ...territory,
      realm: state?.name ?? territory.realm,
      cardSlug: isHeart ? state.slug : slug,
    };
  });
}

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response.json() as Promise<T>;
}

export const fetchManifest = (tilesUrl: string) => fetchJson<Manifest>(`${tilesUrl}/manifest.json`);

export const fetchRelief = (tilesUrl: string) => fetchJson<Relief>(`${tilesUrl}/relief.json`);

export const fetchTerrain = (tilesUrl: string) => fetchJson<Terrain>(`${tilesUrl}/terrain.json`);

export const fetchTerritories = async (tilesUrl: string, epoch: Epoch): Promise<Territory[]> =>
  epoch.files ? readIndex(await fetchJson<EpochIndex>(`${tilesUrl}/${epoch.files.index}`)) : [];

export const fetchDisputes = (tilesUrl: string, { disputes }: Manifest) =>
  fetchJson<Disputes>(`${tilesUrl}/${disputes}`);

export const fetchPlaceNames = async (
  tilesUrl: string,
  manifest: Manifest,
  kind: PlaceNameKind,
): Promise<PlaceName[]> => (manifest[kind] ? fetchJson(`${tilesUrl}/${manifest[kind]}`) : []);

export async function fetchRoutes(tilesUrl: string, { routes }: Manifest): Promise<Route[]> {
  const found: Route[] = routes ? await fetchJson(`${tilesUrl}/${routes}`) : [];
  return found.map((route) => ({
    ...{ ...OLD_ROUTE, ...route },
    ...{ otherKinds: route.otherKinds ?? [], stops: route.stops ?? [] },
    ...{ causes: route.causes ?? [], figures: route.figures ?? [] },
    goods:
      route.goods ??
      (route.resource ? [{ name: route.resource, direction: 'none', leg: null }] : []),
    states: route.states.map((state) => ({ ...state, role: state.role ?? null })),
    legs: route.legs.map((leg) => ({ ...OLD_LEG, ...leg })),
  }));
}

/** In the order in which they happened. */
export const fetchEvents = async (
  tilesUrl: string,
  { events }: Manifest,
): Promise<HistoricalEvent[]> => (events ? fetchJson(`${tilesUrl}/${events}`) : []);

/** In the order in which they started. */
export const fetchWars = async (tilesUrl: string, { wars }: Manifest): Promise<War[]> =>
  wars ? fetchJson(`${tilesUrl}/${wars}`) : [];

/** In the order in which they started. */
export const fetchCampaigns = async (
  tilesUrl: string,
  { campaigns }: Manifest,
): Promise<Campaign[]> => (campaigns ? fetchJson(`${tilesUrl}/${campaigns}`) : []);

export const fetchCities = async (
  tilesUrl: string,
  manifest: Manifest,
  kind: PlaceKind,
): Promise<City[]> =>
  manifest[kind]
    ? readCities(await fetchJson<CityIndex>(`${tilesUrl}/${manifest[kind]}`), kind)
    : [];
