import { toHistoricalYear } from '@histograph/domain';
import t from './i18n/es.json';

export function formatYear(astronomicalYear: number): string {
  const { era, year } = toHistoricalYear(astronomicalYear);
  return era === 'BC' ? `${year} ${t.bc}` : String(year);
}

const date = new Intl.DateTimeFormat('es', { dateStyle: 'medium', timeStyle: 'short' });
/** Of now, not of the map. */
export const formatDate = (iso: string): string => date.format(new Date(iso));
