import { FIRST_YEAR } from '@histograph/domain';

/** Astronomical years, both included. */
export interface Period {
  from: number;
  to: number;
}

export interface EpochLimits {
  /** How many territories one epoch may have: they set the weight of its heaviest tile. */
  territories: number;
  years: number;
  /** The epochs start in round years. */
  step: number;
}

export const overlap = (a: Period, b: Period): boolean => a.from <= b.to && a.to >= b.from;

export const LIMITS: EpochLimits = { territories: 600, years: 500, step: 10 };

/**
 * Splits the timeline so that no epoch has too many territories, and covers all of it, also
 * the years without data. Only an epoch of the shortest length can go over the limit.
 */
export function splitEpochs(
  territories: readonly Period[],
  { from, to }: Period,
  limits: EpochLimits = LIMITS,
): Period[] {
  const count = (period: Period) => territories.filter((t) => overlap(t, period)).length;
  const epochs: Period[] = [];
  for (let start = from; start <= to; ) {
    // The first one ends right before a round year, and the rest start in it.
    let end = Math.floor(start / limits.step) * limits.step + limits.step - 1;
    while (
      end < to &&
      end + limits.step - start < limits.years &&
      count({ from: start, to: end + limits.step }) <= limits.territories
    ) {
      end += limits.step;
    }
    epochs.push({ from: start, to: Math.min(end, to) });
    start = end + 1;
  }
  return epochs;
}

/**
 * The epochs that cover all the territories. The previous ones stay while none has too many, so
 * that a change does not move the limits of the ones after it.
 */
export function planEpochs(
  territories: readonly Period[],
  previous: readonly Period[] = [],
  limits: EpochLimits = LIMITS,
): Period[] {
  if (!territories.length) throw new Error('There are no territories to publish');
  const to = territories.reduce((last, period) => Math.max(last, period.to), FIRST_YEAR);
  const fits = (epoch: Period) =>
    epoch.to - epoch.from < limits.step ||
    territories.filter((t) => overlap(t, epoch)).length <= limits.territories;
  if (previous.at(-1)?.to === to && previous.every(fits)) {
    return previous.map(({ from, to }) => ({ from, to }));
  }
  return splitEpochs(territories, { from: FIRST_YEAR, to }, limits);
}
