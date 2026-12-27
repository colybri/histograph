import { describe, expect, it } from 'vitest';
import {
  FIRST_YEAR,
  fromPostgresYear,
  toAstronomicalYear,
  toHistoricalYear,
  toPostgresDate,
  toPostgresRange,
} from '../src/index.ts';

const cases = [
  { historical: { era: 'BC', year: 4000 }, astronomical: -3999, postgres: -4000 },
  { historical: { era: 'BC', year: 27 }, astronomical: -26, postgres: -27 },
  { historical: { era: 'BC', year: 1 }, astronomical: 0, postgres: -1 },
  { historical: { era: 'AD', year: 1 }, astronomical: 1, postgres: 1 },
  { historical: { era: 'AD', year: 1945 }, astronomical: 1945, postgres: 1945 },
] as const;

describe('years', () => {
  it.each(cases)('converts $historical.year $historical.era', (c) => {
    expect(toAstronomicalYear(c.historical)).toBe(c.astronomical);
    expect(toHistoricalYear(c.astronomical)).toEqual(c.historical);
    expect(fromPostgresYear(c.postgres)).toBe(c.astronomical);
  });

  it('goes from 1 BC to AD 1 in one step', () => {
    const last = toAstronomicalYear({ era: 'BC', year: 1 });
    expect(toHistoricalYear(last + 1)).toEqual({ era: 'AD', year: 1 });
  });

  it('starts the timeline in 4000 BC', () => {
    expect(toHistoricalYear(FIRST_YEAR)).toEqual({ era: 'BC', year: 4000 });
  });

  it.each([0, -5, 1.5, Number.NaN])('rejects %s as a historical year', (year) => {
    expect(() => toAstronomicalYear({ era: 'AD', year })).toThrow(RangeError);
  });

  it('rejects year zero from PostgreSQL and fractional years', () => {
    expect(() => fromPostgresYear(0)).toThrow(RangeError);
    expect(() => toHistoricalYear(0.5)).toThrow(RangeError);
  });

  it('writes dates and periods as PostgreSQL does', () => {
    expect(toPostgresDate(-3999)).toBe('4000-01-01 BC');
    expect(toPostgresDate(476)).toBe('0476-01-01');
    // From 27 BC to the last day of 1 BC.
    expect(toPostgresRange(-26, 0)).toBe('[0027-01-01 BC,0001-01-01)');
    expect(() => toPostgresRange(1, 0)).toThrow(RangeError);
  });
});
