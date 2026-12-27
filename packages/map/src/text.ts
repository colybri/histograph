import { toHistoricalYear } from '@histograph/domain';
import es from './i18n/es.json' with { type: 'json' };

export const t = es;

export function formatYear(astronomicalYear: number): string {
  const { era, year } = toHistoricalYear(astronomicalYear);
  return era === 'BC' ? `${year} ${t.bc}` : String(year);
}

/** From the first year to the last one, without repeating the era. */
export function formatPeriod(from: number, to: number): string {
  if (from === to) return formatYear(from);
  if (to <= 0) return `${toHistoricalYear(from).year} – ${formatYear(to)}`;
  return `${formatYear(from)} – ${formatYear(to)}${from <= 0 ? ` ${t.ad}` : ''}`;
}

const areas = new Intl.NumberFormat('es', { maximumSignificantDigits: 3 });

/** Rounded, because the borders are approximate. */
export const formatArea = (km2: number) => `${areas.format(km2)} km²`;
