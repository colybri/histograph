import { toHistoricalYear } from '@histograph/domain';
import t from './i18n/es.json';

export function formatYear(astronomicalYear: number): string {
  const { era, year } = toHistoricalYear(astronomicalYear);
  return era === 'BC' ? `${year} ${t.bc}` : String(year);
}
