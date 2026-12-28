import { type Dating, type HistoricalDate, toHistoricalYear } from '@histograph/domain';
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

const dayAndMonth = ({ month, day }: HistoricalDate) =>
  [day, t.months[(month ?? 0) - 1]].filter(Boolean).join(' de ');

export function formatDate(date: HistoricalDate): string {
  const year = formatYear(date.year);
  return date.month === null ? year : `${dayAndMonth(date)} de ${year}`;
}

/** As exact as its source: "2 de agosto de 216 a. C.", "hacia 1200" or "6 de abril – 29 de mayo de 1453". */
export function formatDating({ first, last, approximate }: Dating): string {
  const around = approximate ? `${t.around} ${first.day === null ? '' : 'el '}` : '';
  if (first.month === null && last.month === null) {
    return around + formatPeriod(first.year, last.year);
  }
  const [start, end] = [formatDate(first), formatDate(last)];
  if (start === end) return around + start;
  const isOneYear = first.year === last.year && first.month !== null && last.month !== null;
  return `${around}${isOneYear ? dayAndMonth(first) : start} – ${end}`;
}

const areas = new Intl.NumberFormat('es', { maximumSignificantDigits: 3 });

/** Rounded, because the borders are approximate. */
export const formatArea = (km2: number) => `${areas.format(km2)} km²`;
