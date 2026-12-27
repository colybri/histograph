import { expect, it } from 'vitest';
import { splitEpochs } from '../src/tiles/epochs.ts';

const limits = { territories: 3, years: 500, step: 10 };
const yearly = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ from: from + i, to: from + i }));

it('covers the whole timeline without gaps, also where there is no data', () => {
  const epochs = splitEpochs([{ from: 1500, to: 1600 }], { from: -3999, to: 2024 }, limits);
  expect(epochs[0]?.from).toBe(-3999);
  expect(epochs.at(-1)?.to).toBe(2024);
  for (const [i, epoch] of epochs.entries()) {
    if (i > 0) expect(epoch.from).toBe((epochs[i - 1]?.to ?? 0) + 1);
    expect(epoch.to - epoch.from).toBeLessThan(limits.years);
  }
});

it('makes epochs shorter where there are more territories', () => {
  const territories = [{ from: 0, to: 99 }, ...yearly(100, 119)];
  expect(splitEpochs(territories, { from: 0, to: 119 }, limits)).toEqual([
    { from: 0, to: 99 },
    { from: 100, to: 109 },
    { from: 110, to: 119 },
  ]);
});
