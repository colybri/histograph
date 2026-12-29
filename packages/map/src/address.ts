import { toAstronomicalYear, toHistoricalYear } from '@histograph/domain';
import type { RouteClass, RouteKind } from './data.ts';

/**
 * The year in the address of the page, so that a view can be shared. It is written as people
 * count: `?year=-27` is 27 BC, and there is no year 0.
 */
export function readYear(search: string): number | undefined {
  const text = new URLSearchParams(search).get('year') ?? '';
  if (!/^-?[1-9]\d{0,3}$/.test(text)) return undefined;
  const year = Number(text);
  return toAstronomicalYear(year < 0 ? { era: 'BC', year: -year } : { era: 'AD', year });
}

/** In the order in which they are listed. */
export const ROUTE_CLASSES: readonly RouteClass[] = [
  ...(['trade', 'military', 'exploration', 'migration', 'cultural', 'road'] as const),
];
export const layerOfRoute = (kind: RouteKind) =>
  kind === 'river' ? 'rivers' : (`routes-${kind}` as const);

/** What the map can also draw, apart from the states. Each one is only loaded when it is on. */
export const LAYERS = [
  'cities',
  'sites',
  'disputes',
  'toponyms',
  'ethnonyms',
  'rivers',
  'routes-trade',
  'routes-military',
  'routes-exploration',
  'routes-migration',
  'routes-cultural',
  'routes-road',
  'events',
  'relief',
] as const;
export type Layer = (typeof LAYERS)[number];

/** The ones that nobody sees until they turn them on, so that the map is not too full. */
export const OFF_AT_FIRST: readonly Layer[] = [
  ...(['toponyms', 'ethnonyms', 'rivers'] as const),
  ...[...ROUTE_CLASSES.map(layerOfRoute), 'events' as const],
];
/** One layer had all of them, and there can be links to it. */
const ALL_ROUTES = 'routes';

/** The layers that are off. The address says what changes: `?without=cities,relief&with=toponyms`. */
export function readHidden(search: string): Layer[] {
  const params = new URLSearchParams(search);
  const [off = [], on = []] = ['without', 'with'].map((name) => params.get(name)?.split(','));
  const isOn = (layer: Layer) =>
    on.includes(layer) || (on.includes(ALL_ROUTES) && /^(rivers$|routes-)/.test(layer));
  return LAYERS.filter((layer) =>
    OFF_AT_FIRST.includes(layer) ? !isOn(layer) : off.includes(layer),
  );
}

export function writeHidden(search: string, hidden: readonly Layer[]): string {
  const params = new URLSearchParams(search);
  const changed = LAYERS.filter((layer) => hidden.includes(layer) !== OFF_AT_FIRST.includes(layer));
  for (const [name, layers] of [
    ['without', changed.filter((layer) => hidden.includes(layer))],
    ['with', changed.filter((layer) => !hidden.includes(layer))],
  ] as const) {
    if (layers.length) params.set(name, layers.join(','));
    else params.delete(name);
  }
  return format(params);
}

export function writeYear(search: string, astronomicalYear: number): string {
  const { era, year } = toHistoricalYear(astronomicalYear);
  const params = new URLSearchParams(search);
  params.set('year', String(era === 'BC' ? -year : year));
  return format(params);
}

/** The page of a battle or of a siege. */
export const battleAddress = (slug: string): string => `/batalla?event=${encodeURIComponent(slug)}`;

export const readBattle = (search: string): string | null =>
  new URLSearchParams(search).get('event');

/** The map in the year and in the place of an event, with its layer on. */
export function mapAddress({ from, point }: { from: number; point: [number, number] }): string {
  const [longitude, latitude] = point;
  const shown = OFF_AT_FIRST.filter((layer) => layer !== 'events');
  return `/${writeYear(writeHidden('', shown), from)}#6/${latitude}/${longitude}`;
}

/** A comma means nothing in an address, so it can stay as people write it. */
const format = (params: URLSearchParams) => `?${String(params).replaceAll('%2C', ',')}`;
