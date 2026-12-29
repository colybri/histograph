import { type Dating, dateOfDay, daysOf, type HistoricalDate, type Span } from '@histograph/domain';
import type { Campaign, HistoricalEvent, Leg, Route, War } from './data.ts';
import { partsOf } from './war-card.tsx';

type Point = [longitude: number, latitude: number];

/** How exact the dates of what is played are. */
export type Grain = 'year' | 'month' | 'day';

/** A war, a campaign or a route that advances, played day by day. */
export interface March {
  slug: string;
  dating: Dating;
  grain: Grain;
  /** The addresses of its events. */
  events: ReadonlySet<string>;
  /** Whether it is a route, which plays with nothing else. */
  isRoute: boolean;
}

/** The most exact of its dates, so that it does not seem to know more than its sources. */
export function marchOf(
  of: War | Campaign,
  campaigns: readonly Campaign[],
  events: readonly HistoricalEvent[],
): March {
  const dates = [
    ...[of.first, of.last],
    ...campaigns.flatMap(({ first, last }) => [first, last]),
    ...campaigns.flatMap(({ movements }) =>
      movements.flatMap(({ departed, arrived }) => [departed, arrived]),
    ),
    ...events.flatMap(({ first, last }) => [first, last]),
  ];
  return {
    ...{ slug: of.slug, dating: of, grain: grainOf(dates), isRoute: false },
    events: new Set(events.map(({ slug }) => slug)),
  };
}

function grainOf(dates: readonly HistoricalDate[]): Grain {
  if (dates.some(({ day }) => day !== null)) return 'day';
  return dates.some(({ month }) => month !== null) ? 'month' : 'year';
}

/** From when its first leg left until the last one arrived. Nothing if it does not advance. */
export function marchOfRoute({ slug, calendar, legs }: Route): March | null {
  const trips = legs.flatMap(({ trip }) => trip ?? []);
  const [first] = trips.toSorted((a, b) => a.start - b.start);
  const last = trips.toSorted((a, b) => a.end - b.end).at(-1);
  if (!first || !last) return null;
  const whole = { ...{ first: first.departed, last: last.arrived }, approximate: false, calendar };
  const [start, end] = daysOf(whole);
  return {
    ...{ slug, events: new Set<string>(), isRoute: true },
    // The routes that are part of it can have another calendar.
    dating:
      start <= first.start && last.end <= end
        ? whole
        : {
            ...whole,
            first: dateOfDay(first.start, calendar),
            last: dateOfDay(last.end, calendar),
          },
    grain: grainOf(trips.flatMap(({ departed, arrived }) => [departed, arrived])),
  };
}

/** The routes that are part of this one, and the ones that are part of them. */
export function routePartsOf({ slug }: Pick<Route, 'slug'>, routes: readonly Route[]): Route[] {
  const found = new Map<string, Route>();
  const add = (larger: string) => {
    for (const route of routes) {
      if (route.parent !== larger || route.slug === slug || found.has(route.slug)) continue;
      found.set(route.slug, route);
      add(route.slug);
    }
  };
  add(slug);
  return [...found.values()];
}

/** A route with the legs and the stops of its parts. It plays if any of them advances. */
export function wholeOf(route: Route, routes: readonly Route[]): Route {
  const parts = routePartsOf(route, routes);
  if (!parts.length) return route;
  return {
    ...route,
    journey: route.journey || parts.some(({ journey }) => journey),
    legs: [route, ...parts].flatMap(({ legs }) => legs),
    stops: [route, ...parts].flatMap(({ stops }) => stops),
  };
}

/** The colour of each part of a route, from 1: the one of the part of this one that it is in. */
export function coloursOf(route: Route, routes: readonly Route[]): Map<string, number> {
  const own = routes.filter(({ parent, slug }) => parent === route.slug && slug !== route.slug);
  return new Map(
    own.flatMap((part, i) =>
      [part, ...routePartsOf(part, routes)].map(({ slug }) => [slug, i + 1] as const),
    ),
  );
}

/** What the colours of a route tell apart while it is open. */
export interface Groups {
  by: 'branch' | 'stage';
  /** In the order of its legs. The colour of each one is its place, from 1. */
  names: string[];
}
/** Its branches or, if it has none, its stages. Nothing if it is all the same. */
export function groupsOf({ legs }: Pick<Route, 'legs'>): Groups | null {
  for (const by of ['branch', 'stage'] as const) {
    const names = [...new Set(legs.flatMap((leg) => leg[by] ?? []))];
    // With only one, it is told from the legs that have none.
    if (names.length > 1 || (names.length === 1 && legs.some((leg) => !leg[by]))) {
      return { by, names };
    }
  }
  return null;
}

/** The date of a day, without leaving the years of what is played, which can be whole ones. */
export function dateIn({ first, last, calendar }: Dating, day: number) {
  const date = dateOfDay(day, calendar);
  if (date.year < first.year) return { year: first.year, month: 1, day: 1 };
  if (date.year > last.year) return { year: last.year, month: 12, day: 31 };
  return date;
}

export const toGrain = (date: HistoricalDate, grain: Grain): HistoricalDate => ({
  year: date.year,
  month: grain === 'year' ? null : date.month,
  day: grain === 'day' ? date.day : null,
});

/** The same day of another month, or the last one if that month is shorter. */
export function addMonths(dating: Dating, day: number, months: number): number {
  const { calendar } = dating;
  const date = dateOfDay(day, calendar);
  const total = date.year * 12 + date.month - 1 + months;
  const month = { year: Math.floor(total / 12), month: (((total % 12) + 12) % 12) + 1, day: null };
  const [start, end] = daysOf({ first: month, last: month, approximate: false, calendar });
  return Math.min(start + date.day - 1, end);
}

const SECONDS_PER_DAY = 1 / 40;
const [SHORTEST, LONGEST] = [8, 60];
/** How long it takes to play them. */
export const secondsFor = (days: number): number =>
  Math.min(LONGEST, Math.max(SHORTEST, days * SECONDS_PER_DAY));

/** How much of a movement is done at the end of a day, from 0 to 1. */
export const doneBy = ({ start, end }: Span, day: number): number =>
  Math.min(1, Math.max(0, (day - start + 1) / (end - start + 1)));

/** The first part of a line, and where it points at its end, in degrees from the north. */
export function advance(
  line: readonly Point[],
  part: number,
): { line: Point[]; bearing: number } | null {
  const lengths = line.slice(1).map((point, i) => distance(line[i] ?? point, point));
  let left = lengths.reduce((sum, length) => sum + length, 0) * part;
  const [start] = line;
  if (!start || left <= 0) return null;
  const done: Point[] = [start];
  for (const [i, length] of lengths.entries()) {
    const [from, to] = [line[i] ?? start, line[i + 1] ?? start];
    const step = length > left ? left / length : 1;
    done.push([from[0] + (to[0] - from[0]) * step, from[1] + (to[1] - from[1]) * step]);
    left -= length;
    // What is left of adding decimals is not another step.
    if (left <= 1e-9) return { line: done, bearing: bearing(from, to) };
  }
  return { line: done, bearing: bearing(line.at(-2) ?? start, line.at(-1) ?? start) };
}

/** Where the heads of the arrow of a leg go: at the end that it reaches, or at both. */
export function headsOf(
  line: readonly Point[],
  direction: Leg['direction'],
): { point: Point; bearing: number }[] {
  const ways = [
    ...(direction === 'forward' || direction === 'both' ? [line] : []),
    ...(direction === 'backward' || direction === 'both' ? [line.toReversed()] : []),
  ];
  return ways.flatMap((way) => {
    const [point, whole] = [way.at(-1), advance(way, 1)];
    return point && whole ? [{ point, bearing: whole.bearing }] : [];
  });
}

/** Only to compare it with others. */
export const lengthOf = (line: readonly Point[]): number =>
  line.slice(1).reduce((sum, point, i) => sum + distance(line[i] ?? point, point), 0);

const radians = (degrees: number) => (degrees * Math.PI) / 180;
/** Only to compare the parts of a line, so the Earth can be flat around each one. */
const distance = (a: Point, b: Point) =>
  Math.hypot((b[0] - a[0]) * Math.cos(radians((a[1] + b[1]) / 2)), b[1] - a[1]);
/** As the map draws it, which stretches it towards the poles. */
const bearing = (a: Point, b: Point) => {
  const north = (latitude: number) => Math.log(Math.tan(Math.PI / 4 + radians(latitude) / 2));
  return (Math.atan2(radians(b[0] - a[0]), north(b[1]) - north(a[1])) * 180) / Math.PI;
};

/**
 * The side of a campaign, counting from 1, or 0 if it has none. When it is seen from a larger
 * war, it is the side of that war with one of the members of its own.
 */
export function sideOf(campaign: Campaign, wars: readonly War[], seen?: War): number {
  if (campaign.side === null) return 0;
  if (!seen || seen.slug === campaign.war) return campaign.side;
  const own = wars.find(({ slug }) => slug === campaign.war)?.sides[campaign.side - 1];
  const states = new Set(own?.members.flatMap(({ state }) => state ?? []));
  const found = seen.sides.findIndex(
    ({ name, members }) =>
      name === own?.name || members.some(({ state }) => state !== null && states.has(state)),
  );
  return found + 1;
}

/** The campaigns of a war and of the ones that are part of it. */
export function campaignsOf(
  campaigns: readonly Campaign[],
  wars: readonly War[],
  { slug }: War,
): Campaign[] {
  const parts = partsOf(wars, slug);
  return campaigns.filter(({ war }) => war !== null && parts.has(war));
}
/** What happened in it: what is of the war itself, and of its campaigns. */
export function eventsOf(
  events: readonly HistoricalEvent[],
  wars: readonly War[],
  { slug }: War,
  own: readonly Campaign[],
): HistoricalEvent[] {
  const parts = partsOf(wars, slug);
  const inCampaigns = new Set(own.flatMap((campaign) => campaign.events));
  return events.filter(
    (event) => (event.war !== null && parts.has(event.war)) || inCampaigns.has(event.slug),
  );
}
