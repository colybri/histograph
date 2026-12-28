import { toHistoricalYear } from '@histograph/domain';
import t from './i18n/es.json';

export function formatYear(astronomicalYear: number): string {
  const { era, year } = toHistoricalYear(astronomicalYear);
  return era === 'BC' ? `${year} ${t.bc}` : String(year);
}

/** Nothing at one end is that it goes on. */
export function formatPeriod(from: number | null, to: number | null): string {
  if (from === null) return to === null ? t.always : `${t.until} ${formatYear(to)}`;
  if (to === null) return `${t.fromYear} ${formatYear(from)}`;
  return from === to ? formatYear(from) : `${formatYear(from)} – ${formatYear(to)}`;
}

const date = new Intl.DateTimeFormat('es', { dateStyle: 'medium', timeStyle: 'short' });
/** Of now, not of the map. */
export const formatDate = (iso: string): string => date.format(new Date(iso));
