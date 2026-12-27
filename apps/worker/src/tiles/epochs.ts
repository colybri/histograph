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
  const count = (period: Period) =>
    territories.filter((t) => t.from <= period.to && t.to >= period.from).length;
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
