/**
 * Years are handled in astronomical numbering, which has a year zero:
 * AD 1 is 1, 1 BC is 0 and 4000 BC is -3999. People never see these numbers.
 */
export type Era = 'BC' | 'AD';

export interface HistoricalYear {
  era: Era;
  year: number;
}

/** 4000 BC, where the timeline starts. */
export const FIRST_YEAR = -3999;

export function toAstronomicalYear({ era, year }: HistoricalYear): number {
  if (!Number.isInteger(year) || year < 1) {
    throw new RangeError(`A historical year is a whole number from 1, not ${year}`);
  }
  return era === 'BC' ? 1 - year : year;
}

export function toHistoricalYear(astronomicalYear: number): HistoricalYear {
  if (!Number.isInteger(astronomicalYear)) {
    throw new RangeError(`An astronomical year is a whole number, not ${astronomicalYear}`);
  }
  return astronomicalYear > 0
    ? { era: 'AD', year: astronomicalYear }
    : { era: 'BC', year: 1 - astronomicalYear };
}

/** PostgreSQL has no year zero either: `extract(year ...)` returns -1 for 1 BC. */
export function fromPostgresYear(postgresYear: number): number {
  return postgresYear < 0
    ? toAstronomicalYear({ era: 'BC', year: -postgresYear })
    : toAstronomicalYear({ era: 'AD', year: postgresYear });
}
