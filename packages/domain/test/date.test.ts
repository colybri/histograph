import { describe, expect, it } from 'vitest';
import {
  type Calendar,
  fromEdtf,
  type HistoricalDate,
  isDate,
  toEdtf,
  toPostgresDays,
  usualCalendar,
} from '../src/index.ts';

const on = (year: number, month: number | null = null, day: number | null = null) => ({
  ...{ year, month, day },
});
const dating = (
  first: HistoricalDate,
  last = first,
  calendar: Calendar = 'julian',
  approximate = false,
) => ({ first, last, calendar, approximate });

describe('dates', () => {
  it('knows the days that each date can be', () => {
    // Known pairs of both calendars: Cannae, Hastings, and the change of calendar.
    expect(toPostgresDays(dating(on(-215, 8, 2)))).toBe('[0216-07-29 BC,0216-07-30 BC)');
    expect(toPostgresDays(dating(on(1066, 10, 14)))).toBe('[1066-10-20,1066-10-21)');
    expect(toPostgresDays(dating(on(1582, 10, 4)))).toBe('[1582-10-14,1582-10-15)');
    expect(toPostgresDays(dating(on(1815, 6, 18), undefined, 'gregorian'))).toBe(
      '[1815-06-18,1815-06-19)',
    );
    expect(toPostgresDays(dating(on(1936, 7, 17), on(1939, 4), 'gregorian'))).toBe(
      '[1936-07-17,1939-05-01)',
    );
    // A leap day that only one of them has.
    expect(toPostgresDays(dating(on(1500, 2)))).toBe('[1500-02-10,1500-03-11)');
    // Whole years are the ones of the map.
    expect(toPostgresDays(dating(on(-479)))).toBe('[0480-01-01 BC,0479-01-01 BC)');
    expect(toPostgresDays(dating(on(0), on(1)))).toBe('[0001-01-01 BC,0002-01-01)');
    expect(toPostgresDays(dating(on(1492), on(1492, 3, 31)))).toBe('[1492-01-01,1492-04-10)');
    expect(toPostgresDays(dating(on(-3999, 12, 31), undefined, 'gregorian'))).toBe(
      '[4000-12-31 BC,3999-01-01 BC)',
    );
  });

  it('refuses the ones that do not exist, or end before they start', () => {
    expect(isDate(on(1500, 2, 29), 'julian')).toBe(true);
    expect(isDate(on(1500, 2, 29), 'gregorian')).toBe(false);
    expect(isDate(on(2000, 2, 29), 'gregorian')).toBe(true);
    // 5 BC is a leap year in both.
    expect(isDate(on(-4, 2, 29), 'gregorian')).toBe(true);
    for (const wrong of [on(1.5), on(1, 13), on(1, 4, 31), on(1, 0), on(1, null, 5), on(1, 1, 0)]) {
      expect(isDate(wrong, 'julian')).toBe(false);
      expect(() => toPostgresDays(dating(wrong))).toThrow(RangeError);
    }
    for (const [first, last] of [
      [on(2), on(1)],
      [on(1, 5), on(1, 4)],
      [on(1, 5, 3), on(1, 5, 2)],
    ] as const) {
      expect(() => toPostgresDays(dating(first, last))).toThrow('before');
    }
  });

  it('writes and reads them in EDTF', () => {
    for (const [text, value] of [
      ['-0215-08-02', dating(on(-215, 8, 2))],
      ['0000', dating(on(0))],
      ['-1199~', dating(on(-1199), undefined, 'julian', true)],
      ['1936-07/1939-04-01', dating(on(1936, 7), on(1939, 4, 1))],
      ['1200-05~/1201~', dating(on(1200, 5), on(1201), 'julian', true)],
    ] as const) {
      expect(toEdtf(value)).toBe(text);
      expect(fromEdtf(text, 'julian')).toEqual(value);
    }
    expect(() => fromEdtf('someday', 'julian')).toThrow(RangeError);
  });

  it('knows the usual calendar of a date', () => {
    expect(usualCalendar(on(-215, 8, 2))).toBe('julian');
    expect(usualCalendar(on(1582, 10, 4))).toBe('julian');
    expect(usualCalendar(on(1582, 10, 15))).toBe('gregorian');
    expect(usualCalendar(on(1815))).toBe('gregorian');
  });
});
