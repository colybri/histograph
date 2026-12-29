import { expect, it } from 'vitest';
import { changeFrom, Evolution } from '../src/evolution.ts';

it('gives time to each of the borders, and skips the years without them', () => {
  const evolution = new Evolution([
    { from: 201, to: 1000 },
    { from: 1, to: 50 },
    { from: 51, to: 51 },
  ]);
  // Two seconds for 50 years, half for only one, and no more than two and a half.
  expect(evolution.seconds).toBe(5);
  expect([evolution.first, evolution.last]).toEqual([1, 1000]);
  const years = [0, 1, 1.99, 2, 2.49, 2.5, 3.75, 5, 9].map((s) => evolution.yearAt(s));
  expect(years).toEqual([1, 26, 50, 51, 51, 201, 601, 1000, 1000]);
});

it('goes on from the year where it stopped', () => {
  const evolution = new Evolution([
    { from: -100, to: -51 },
    { from: 1, to: 300 },
  ]);
  for (const year of [-100, -77, -51, 1, 299]) {
    expect(evolution.yearAt(evolution.secondsAt(year))).toBe(year);
  }
  expect(evolution.yearAt(evolution.secondsAt(-20))).toBe(1);
  expect(evolution.secondsAt(500)).toBe(evolution.seconds);
});

it('does not take minutes for a state with many borders', () => {
  const periods = Array.from({ length: 200 }, (_, i) => ({ from: i * 2, to: i * 2 + 1 }));
  const evolution = new Evolution(periods);
  expect(evolution.seconds).toBe(45);
  expect(evolution.yearAt(22.51)).toBe(200);
});

it('finds the closest change of a border on each side of a year', () => {
  const periods = [
    { from: 10, to: 19 },
    { from: 20, to: 29 },
    { from: 40, to: 49 },
  ];
  expect(changeFrom(periods, 15, 1)).toBe(20);
  expect(changeFrom(periods, 20, -1)).toBe(10);
  // Its borders end in 29, and the change is seen in the next year.
  expect(changeFrom(periods, 25, 1)).toBe(30);
  expect(changeFrom(periods, 50, 1)).toBeUndefined();
  expect(changeFrom([], 15, -1)).toBeUndefined();
});
