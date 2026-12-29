export interface Period {
  from: number;
  to: number;
}

/** How long some borders are seen for: more if they lasted, but without waiting for centuries. */
const YEARS_PER_SECOND = 25;
const [SHORTEST, LONGEST] = [0.5, 2.5];
/** The whole history of a state, so that one with many borders does not take minutes. */
const MAX_SECONDS = 45;

/**
 * The history of a state as an animation. Each of its borders takes its time, and the years in
 * which it had none are skipped.
 */
export class Evolution {
  readonly first: number;
  readonly last: number;
  readonly seconds: number;
  readonly #steps: (Period & { start: number; seconds: number })[] = [];

  /** With the years of each of its borders. */
  constructor(periods: readonly Period[]) {
    const inOrder = periods.toSorted((a, b) => a.from - b.from);
    const [first, last] = [inOrder[0], inOrder.at(-1)];
    if (!first || !last) throw new Error('A state without borders has no evolution');
    this.first = first.from;
    this.last = last.to;
    const natural = inOrder.map(({ from, to }) =>
      Math.min(LONGEST, Math.max(SHORTEST, (to - from + 1) / YEARS_PER_SECOND)),
    );
    const total = natural.reduce((sum, seconds) => sum + seconds, 0);
    this.seconds = Math.min(total, MAX_SECONDS);
    let start = 0;
    inOrder.forEach(({ from, to }, i) => {
      const seconds = ((natural[i] ?? 0) * this.seconds) / total;
      this.#steps.push({ from, to, start, seconds });
      start += seconds;
    });
  }

  yearAt(seconds: number): number {
    const step = this.#steps.findLast(({ start }) => start <= seconds) ?? this.#steps[0];
    if (!step) return this.first;
    const years = Math.floor(
      ((seconds - step.start) / step.seconds) * (step.to - step.from + 1) + 1e-6,
    );
    return Math.min(step.to, step.from + Math.max(0, years));
  }

  /** Where to go on from. The years without borders lead to the next ones. */
  secondsAt(year: number): number {
    const step = this.#steps.find(({ to }) => to >= year);
    if (!step) return this.seconds;
    const passed = Math.max(0, year - step.from) / (step.to - step.from + 1);
    return step.start + passed * step.seconds;
  }
}

/** The closest year, after or before one, in which any of these borders starts or is no longer. */
export function changeFrom(
  periods: readonly Period[],
  year: number,
  direction: 1 | -1,
): number | undefined {
  const changes = periods
    .flatMap(({ from, to }) => [from, to + 1])
    .filter((change) => (change - year) * direction > 0);
  if (!changes.length) return undefined;
  return direction > 0 ? Math.min(...changes) : Math.max(...changes);
}
