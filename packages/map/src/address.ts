import { toAstronomicalYear, toHistoricalYear } from '@histograph/domain';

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

/** What the map can also draw, apart from the states. Each one is only loaded when it is on. */
export const LAYERS = ['cities', 'disputes', 'relief'] as const;
export type Layer = (typeof LAYERS)[number];

/** The layers that are off: `?without=cities,relief`. */
export function readHidden(search: string): Layer[] {
  const names = (new URLSearchParams(search).get('without') ?? '').split(',');
  return LAYERS.filter((layer) => names.includes(layer));
}

export function writeHidden(search: string, hidden: readonly Layer[]): string {
  const params = new URLSearchParams(search);
  if (hidden.length) params.set('without', hidden.join(','));
  else params.delete('without');
  return format(params);
}

export function writeYear(search: string, astronomicalYear: number): string {
  const { era, year } = toHistoricalYear(astronomicalYear);
  const params = new URLSearchParams(search);
  params.set('year', String(era === 'BC' ? -year : year));
  return format(params);
}

/** A comma means nothing in an address, so it can stay as people write it. */
const format = (params: URLSearchParams) => `?${String(params).replaceAll('%2C', ',')}`;
