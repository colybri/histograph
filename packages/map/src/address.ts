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

export function writeYear(search: string, astronomicalYear: number): string {
  const { era, year } = toHistoricalYear(astronomicalYear);
  const params = new URLSearchParams(search);
  params.set('year', String(era === 'BC' ? -year : year));
  return `?${params}`;
}
