import { toHistoricalYear } from '@histograph/domain';
import t from './i18n/es.json';

const languages = new Intl.DisplayNames('es', { type: 'language' });
/** Such as "español", for "es". */
export const languageName = (code: string): string => languages.of(code) ?? code;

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

const degrees = new Intl.NumberFormat('es', { maximumFractionDigits: 4 });
export function formatPoint({ latitude, longitude }: { latitude: number; longitude: number }) {
  const [north, east] = [latitude < 0 ? t.south : t.north, longitude < 0 ? t.west : t.east];
  return `${degrees.format(Math.abs(latitude))}° ${north}, ${degrees.format(Math.abs(longitude))}° ${east}`;
}

const date = new Intl.DateTimeFormat('es', { dateStyle: 'medium', timeStyle: 'short' });
/** Of now, not of the map. */
export const formatDate = (iso: string): string => date.format(new Date(iso));
