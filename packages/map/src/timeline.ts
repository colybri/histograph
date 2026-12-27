import type { Epoch } from './data.ts';

/**
 * The place of each year on the timeline, from 0 to 1. Every epoch takes the same room, and
 * the epochs with more changes are shorter, so recent centuries are not squeezed at the end.
 */
export class Timeline {
  readonly first: number;
  readonly last: number;
  readonly #epochs: readonly Epoch[];

  constructor(epochs: readonly Epoch[]) {
    const [first, last] = [epochs[0], epochs.at(-1)];
    if (!first || !last) throw new Error('The timeline needs at least one epoch');
    this.#epochs = epochs;
    this.first = first.from;
    this.last = last.to;
  }

  clamp(year: number): number {
    return Math.min(this.last, Math.max(this.first, Math.round(year)));
  }

  epochOf(year: number): number {
    return this.#epochs.findIndex(({ from, to }) => year >= from && year <= to);
  }

  positionOf(year: number): number {
    const index = this.epochOf(this.clamp(year));
    const { from, to } = this.#epoch(index);
    // The middle of the year, so that going back from the position gives the same year.
    return (index + (this.clamp(year) - from + 0.5) / (to - from + 1)) / this.#epochs.length;
  }

  yearAt(position: number): number {
    const place = Math.min(Math.max(position, 0), 1) * this.#epochs.length;
    const index = Math.min(Math.floor(place), this.#epochs.length - 1);
    const { from, to } = this.#epoch(index);
    return Math.min(to, from + Math.floor((place - index) * (to - from + 1)));
  }

  #epoch(index: number): Epoch {
    const epoch = this.#epochs[index];
    if (!epoch) throw new RangeError(`There is no epoch ${index}`);
    return epoch;
  }
}
