import { describe, expect, it } from 'vitest';
import {
  type Dating,
  dateOfDay,
  daysOf,
  type HistoricalDate,
  scheduleLegs,
  scheduleMovements,
} from '../src/index.ts';

const date = (year: number, month: number | null = null, day: number | null = null) => ({
  ...{ year, month, day },
});
const campaign = (first: HistoricalDate, last = first): Dating => ({
  ...{ first, last, approximate: false, calendar: 'julian' },
});
const written = (whole: Dating, movements: [HistoricalDate, HistoricalDate][]) =>
  scheduleMovements(
    whole,
    movements.map(([departed, arrived]) => ({ departed, arrived })),
  ).map(({ start, end }) =>
    [start, end].map((day) => Object.values(dateOfDay(day, 'julian')).join('/')),
  );

describe('dateOfDay', () => {
  it('gives back the day of each calendar', () => {
    for (const calendar of ['julian', 'gregorian'] as const) {
      for (const day of [
        date(-215, 8, 2),
        date(-3999, 1, 1),
        date(1900, 3, 1),
        date(2000, 2, 29),
      ]) {
        const [number] = daysOf({ first: day, last: day, approximate: false, calendar });
        expect(dateOfDay(number, calendar)).toEqual(day);
      }
    }
  });
});

describe('scheduleMovements', () => {
  it('keeps the exact days', () => {
    const whole = campaign(date(1453, 4), date(1453, 5));
    expect(written(whole, [[date(1453, 4, 6), date(1453, 4, 10)]])).toEqual([
      ['1453/4/6', '1453/4/10'],
    ]);
  });

  it('takes the whole of a month or of a year when there is nothing else', () => {
    const whole = campaign(date(1100), date(1101));
    expect(
      written(whole, [
        [date(1100, 5), date(1100, 6)],
        [date(1100, 9), date(1101, 2, 3)],
      ]),
    ).toEqual([
      ['1100/5/1', '1100/6/30'],
      ['1100/9/1', '1101/2/3'],
    ]);
  });

  it('shares a year between the movements that only have the year', () => {
    const [one, two] = scheduleMovements(campaign(date(1100)), [
      { departed: date(1100), arrived: date(1100) },
      { departed: date(1100), arrived: date(1100) },
    ]);
    if (!one || !two) throw new Error('They are missing');
    expect(one.start).toBeLessThan(one.end);
    expect(one.end).toBeLessThan(two.start);
    expect(two.start).toBeLessThan(two.end);
  });

  it('stays in the days of the campaign', () => {
    const whole = campaign(date(1100, 6), date(1100, 7));
    expect(written(whole, [[date(1100), date(1100)]])).toEqual([['1100/6/1', '1100/7/31']]);
  });

  it('refuses the ones that are not in order, or out of the campaign', () => {
    const whole = campaign(date(1100), date(1101));
    const may: [HistoricalDate, HistoricalDate] = [date(1100, 5), date(1100, 5)];
    expect(() => written(whole, [may, [date(1100, 4), date(1100, 4)]])).toThrow(RangeError);
    expect(() => written(whole, [[date(1100, 5), date(1100, 4)]])).toThrow(RangeError);
    expect(() => written(whole, [[date(1102), date(1102)]])).toThrow(RangeError);
    expect(written(whole, [])).toEqual([]);
  });
});

describe('scheduleLegs', () => {
  it('goes along each branch on its own', () => {
    const leg = (branch: string | null) => ({ branch, departed: date(100), arrived: date(100) });
    const spans = scheduleLegs(campaign(date(100)), [leg('a'), leg('b'), leg('a')]);
    // The two of the same one share the year, and the other has it whole.
    expect(spans[0]?.end).toBeLessThan(spans[2]?.start ?? 0);
    expect(spans[1]).toEqual({ start: spans[0]?.start, end: spans[2]?.end });
  });
});
