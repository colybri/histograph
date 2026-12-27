import { expect, it } from 'vitest';
import { planEpochs, splitEpochs } from '../src/tiles/epochs.ts';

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

it('keeps the previous epochs while they fit', () => {
  const before = planEpochs(yearly(0, 29), [], limits);
  const more = { from: 5, to: 5 };
  // Not the ones that it would choose now, but none has too many.
  const chosen = before.map((epoch) => ({ ...epoch, files: null }));
  expect(planEpochs([...yearly(0, 29), more], chosen, limits)).toEqual(before);
});

it('chooses the epochs again when one has too many or the map ends later', () => {
  const previous = [
    { from: -3999, to: 9 },
    { from: 10, to: 29 },
  ];
  const wide = { territories: 3, years: 5000, step: 10 };
  const few = [{ from: 0, to: 29 }];
  expect(planEpochs(few, previous, wide)).toEqual(previous);
  const many = [...few, ...yearly(12, 13), ...yearly(22, 23)];
  expect(planEpochs(many, previous, wide)).not.toEqual(previous);
  expect(planEpochs([{ from: 0, to: 39 }], previous, wide).at(-1)?.to).toBe(39);
});
