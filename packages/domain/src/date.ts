import { toHistoricalYear, toPostgresRange } from './year.ts';

export type Calendar = 'julian' | 'gregorian';

/** As exact as its source: a year, a month of a year, or a day. The year is astronomical. */
export interface HistoricalDate {
  year: number;
  /** From 1 to 12. */
  month: number | null;
  /** Only with a month. */
  day: number | null;
}

/** When something happened, as its source says it. */
export interface Dating {
  first: HistoricalDate;
  /** The same as the first one if it was over at once. */
  last: HistoricalDate;
  /** "Around" that date. */
  approximate: boolean;
  /** The one of the source. It only matters with a month. */
  calendar: Calendar;
}

/** The one that sources use unless they say otherwise. The Gregorian one starts in October 1582. */
export const usualCalendar = ({ year, month, day }: HistoricalDate): Calendar =>
  year * 10_000 + (month ?? 1) * 100 + (day ?? 1) < 15_821_015 ? 'julian' : 'gregorian';

function daysIn(year: number, month: number, calendar: Calendar): number {
  const isLeap = year % 4 === 0 && (calendar === 'julian' || year % 100 !== 0 || year % 400 === 0);
  if (month === 2) return isLeap ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

export function isDate({ year, month, day }: HistoricalDate, calendar: Calendar): boolean {
  const within = (value: number, last: number) =>
    Number.isInteger(value) && value >= 1 && value <= last;
  if (!Number.isInteger(year)) return false;
  if (month === null) return day === null;
  if (!within(month, 12)) return false;
  return day === null || within(day, daysIn(year, month, calendar));
}

/** Days on a scale without calendars, which puts the dates of both on the same one. */
function toDayNumber(year: number, month: number, day: number, calendar: Calendar): number {
  // The years start in March, so that the leap day is the last one.
  const before = month < 3 ? 1 : 0;
  const y = year + 4800 - before;
  const m = month + 12 * before - 3;
  const days = day + Math.floor((153 * m + 2) / 5) + 365 * y + Math.floor(y / 4);
  return calendar === 'julian'
    ? days - 32_083
    : days - Math.floor(y / 100) + Math.floor(y / 400) - 32_045;
}

/** The day that has a number on that scale. */
export function dateOfDay(
  dayNumber: number,
  calendar: Calendar,
): HistoricalDate & { month: number; day: number } {
  const isJulian = calendar === 'julian';
  const a = dayNumber + 32_044;
  const b = isJulian ? 0 : Math.floor((4 * a + 3) / 146_097);
  const c = isJulian ? dayNumber + 32_082 : a - Math.floor((146_097 * b) / 4);
  const d = Math.floor((4 * c + 3) / 1461);
  const e = c - Math.floor((1461 * d) / 4);
  const m = Math.floor((5 * e + 2) / 153);
  return {
    year: 100 * b + d - 4800 + Math.floor(m / 10),
    month: m + 3 - 12 * Math.floor(m / 10),
    day: e - Math.floor((153 * m + 2) / 5) + 1,
  };
}

/** As PostgreSQL writes it, in the Gregorian calendar: `0216-07-29 BC`. */
function toPostgresDay(dayNumber: number): string {
  const { month, day, ...date } = dateOfDay(dayNumber, 'gregorian');
  const { era, year } = toHistoricalYear(date.year);
  const two = (value: number) => String(value).padStart(2, '0');
  return `${String(year).padStart(4, '0')}-${two(month)}-${two(day)}${era === 'BC' ? ' BC' : ''}`;
}

/** The first and the last day that a date can be, on the scale without calendars. */
function limitsOf({ year, month, day }: HistoricalDate, calendar: Calendar): [number, number] {
  // A whole year is the one of the map, whatever the calendar.
  if (month === null) {
    return [toDayNumber(year, 1, 1, 'gregorian'), toDayNumber(year, 12, 31, 'gregorian')];
  }
  const last = day ?? daysIn(year, month, calendar);
  return [toDayNumber(year, month, day ?? 1, calendar), toDayNumber(year, month, last, calendar)];
}

/** The first and the last day in which it can have happened, on a scale without calendars. */
export function daysOf({ first, last, calendar }: Dating): [first: number, last: number] {
  if (!isDate(first, calendar) || !isDate(last, calendar)) throw new RangeError('Not a date');
  const [start, end] = [limitsOf(first, calendar)[0], limitsOf(last, calendar)[1]];
  if (end < start || isBefore(last, first)) throw new RangeError('It ends before it starts');
  return [start, end];
}

/** The days in which it can have happened, as a `daterange`, which excludes its end. */
export function toPostgresDays(dating: Dating): string {
  const [start, end] = daysOf(dating);
  const { first, last } = dating;
  if (first.month === null && last.month === null) return toPostgresRange(first.year, last.year);
  return `[${toPostgresDay(start)},${toPostgresDay(end + 1)})`;
}

/** What one of them does not say cannot be before the other. */
function isBefore(a: HistoricalDate, b: HistoricalDate): boolean {
  if (a.year !== b.year) return a.year < b.year;
  if (a.month === null || b.month === null) return false;
  if (a.month !== b.month) return a.month < b.month;
  return a.day !== null && b.day !== null && a.day < b.day;
}

const isSame = (a: HistoricalDate, b: HistoricalDate) =>
  a.year === b.year && a.month === b.month && a.day === b.day;

/** In EDTF, without the calendar: `-0215-08-02`, `1066~` or `1936-07/1939-04-01`. */
export function toEdtf({ first, last, approximate }: Dating): string {
  const write = ({ year, month, day }: HistoricalDate) =>
    [
      `${year < 0 ? '-' : ''}${String(Math.abs(year)).padStart(4, '0')}`,
      ...[month, day].flatMap((part) => (part === null ? [] : [String(part).padStart(2, '0')])),
    ].join('-') + (approximate ? '~' : '');
  return isSame(first, last) ? write(first) : `${write(first)}/${write(last)}`;
}

/** Only what `toEdtf` writes. */
export function fromEdtf(text: string, calendar: Calendar): Dating {
  const dates = text.split('/').map((part) => {
    const [, year, month, day] = /^(-?\d{4})(?:-(\d\d)(?:-(\d\d))?)?~?$/.exec(part) ?? [];
    if (!year) throw new RangeError(`"${text}" is not a date`);
    return {
      year: Number(year),
      month: month ? Number(month) : null,
      day: day ? Number(day) : null,
    };
  });
  const [first, last = first] = dates;
  if (!first || !last) throw new RangeError(`"${text}" is not a date`);
  return { first, last, approximate: text.endsWith('~'), calendar };
}
