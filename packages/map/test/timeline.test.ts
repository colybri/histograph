import { describe, expect, it } from 'vitest';
import { OFF_AT_FIRST, readHidden, readYear, writeHidden, writeYear } from '../src/address.ts';
import { formatDating, formatPeriod, formatYear } from '../src/text.ts';
import { Timeline } from '../src/timeline.ts';

const timeline = new Timeline([
  { from: -3999, to: -3501, files: null },
  { from: -3500, to: 0, files: { tiles: 'a', index: 'a' } },
  { from: 1, to: 9, files: { tiles: 'b', index: 'b' } },
]);

describe('timeline', () => {
  it('gives the same room to every epoch', () => {
    expect(timeline.yearAt(0)).toBe(-3999);
    expect(timeline.yearAt(1 / 3 + 0.00001)).toBe(-3500);
    expect(timeline.yearAt(1)).toBe(9);
  });

  it('returns to every year from its position, also rounded as the slider does', () => {
    for (let year = timeline.first; year <= timeline.last; year++) {
      const position = Math.round(timeline.positionOf(year) * 100_000) / 100_000;
      expect(timeline.yearAt(position)).toBe(year);
    }
  });

  it('stays inside its limits', () => {
    expect(timeline.clamp(Number.NEGATIVE_INFINITY)).toBe(-3999);
    expect(timeline.clamp(5000)).toBe(9);
  });
});

it('keeps in the address the layers that are off', () => {
  expect(writeHidden('?year=117', ['cities', ...OFF_AT_FIRST, 'relief'])).toBe(
    '?year=117&without=cities,relief',
  );
  expect(readHidden('?year=117&without=relief,other,cities')).toEqual([
    'cities',
    ...OFF_AT_FIRST,
    'relief',
  ]);
  expect(writeHidden('?year=117&without=cities', OFF_AT_FIRST)).toBe('?year=117');
  // The ones that start off are in the address when they are on.
  const [, ...others] = OFF_AT_FIRST;
  expect(readHidden('?with=toponyms')).toEqual(others);
  // There can be links from when one layer had all the routes and the rivers.
  expect(readHidden('?with=routes')).toEqual(['toponyms', 'ethnonyms', 'events']);
  expect(readHidden('?with=routes-trade')).not.toContain('routes-trade');
  expect(readHidden('?with=routes-trade')).toContain('routes-road');
  expect(writeHidden('?year=117', ['cities', ...others])).toBe(
    '?year=117&without=cities&with=toponyms',
  );
  expect(writeHidden('?with=toponyms', OFF_AT_FIRST)).toBe('?');
  expect(writeYear('?without=cities,relief', 5)).toBe('?without=cities,relief&year=5');
});

describe('year in the address', () => {
  it.each([
    ['?year=-27', -26],
    ['?year=-1', 0],
    ['?year=1492', 1492],
  ])('reads and writes %s', (search, year) => {
    expect(readYear(search)).toBe(year);
    expect(writeYear('', year)).toBe(search);
  });

  it.each(['', '?year=0', '?year=abc', '?year=1.5', '?year=99999'])('ignores "%s"', (search) => {
    expect(readYear(search)).toBeUndefined();
  });

  it('keeps the other parameters', () => {
    expect(writeYear('?a=1&year=5', 6)).toBe('?a=1&year=6');
  });
});

it('writes years and periods as people do', () => {
  expect(formatYear(0)).toBe('1 a. C.');
  expect(formatPeriod(-26, 0)).toBe('27 – 1 a. C.');
  expect(formatPeriod(-26, 14)).toBe('27 a. C. – 14 d. C.');
  expect(formatPeriod(100, 200)).toBe('100 – 200');
  expect(formatPeriod(1918, 1918)).toBe('1918');
});

describe('dates of events', () => {
  const on = (year: number, month: number | null = null, day: number | null = null) => ({
    ...{ year, month, day },
  });
  const [cannae, siege] = [on(-215, 8, 2), on(1453, 4, 6)];
  it.each([
    [cannae, cannae, false, '2 de agosto de 216 a. C.'],
    [cannae, cannae, true, 'hacia el 2 de agosto de 216 a. C.'],
    [on(1200), on(1200), true, 'hacia 1200'],
    [on(-26), on(14), false, '27 a. C. – 14 d. C.'],
    [on(1453, 5), on(1453, 5), false, 'mayo de 1453'],
    [siege, on(1453, 5, 29), false, '6 de abril – 29 de mayo de 1453'],
    [siege, on(1454, 1), false, '6 de abril de 1453 – enero de 1454'],
    [siege, on(1453), false, '6 de abril de 1453 – 1453'],
  ])('says as much as the source: %j to %j', (first, last, approximate, text) => {
    expect(formatDating({ first, last, approximate, calendar: 'julian' })).toBe(text);
  });
});
