import { type Calendar, type Dating, daysOf, type HistoricalDate } from './date.ts';

/** When an army left a place and when it reached the next one, as its source says it. */
export interface Movement {
  departed: HistoricalDate;
  arrived: HistoricalDate;
}

/** The days in which something is drawn, counted as `daysOf` does. */
export interface Span {
  start: number;
  end: number;
}

/**
 * The days in which each movement of a campaign is drawn. An army makes them one after the other,
 * so the ones that only have a year or a month share its days between them. It fails if they are
 * not in order, or if one of them is out of the campaign.
 */
export function scheduleMovements(campaign: Dating, movements: readonly Movement[]): Span[] {
  const { calendar } = campaign;
  const [first, last] = daysOf(campaign);
  const limits = (date: HistoricalDate) => daysOf(at(date, calendar));
  // The departures and the arrivals, one after the other, with the days in which each one can be.
  const points = movements.flatMap(({ departed, arrived }) => [limits(departed), limits(arrived)]);
  const earliest: number[] = [];
  for (const [from] of points) earliest.push(Math.max(from, earliest.at(-1) ?? first));
  const latest: number[] = [];
  for (const [, to] of points.toReversed()) latest.unshift(Math.min(to, latest[0] ?? last));

  const days: number[] = [];
  for (let i = 0; i < points.length; ) {
    const [from, to] = [earliest[i] ?? 0, latest[i] ?? 0];
    if (from > to) throw new RangeError('The movements are not in order, or not in the campaign');
    let next = i + 1;
    while (next < points.length && earliest[next] === from && latest[next] === to) next++;
    const steps = next - i - 1;
    for (let step = 0; step <= steps; step++) {
      // One on its own is a departure as soon as it can be, or an arrival as late as it can be.
      const part = steps ? step / steps : i % 2;
      days.push(Math.max(Math.round(from + (to - from) * part), days.at(-1) ?? first));
    }
    i = next;
  }
  return movements.map((_, i) => ({ start: days[2 * i] ?? first, end: days[2 * i + 1] ?? last }));
}

/**
 * The days in which each leg of a journey is drawn. The ones of a branch go one after the other, and
 * so do the ones that are in none, but the branches do not wait for each other.
 */
export function scheduleLegs(
  journey: Dating,
  legs: readonly (Movement & { branch: string | null })[],
): Span[] {
  const spans = new Map<number, Span>();
  for (const branch of new Set(legs.map((leg) => leg.branch))) {
    const own = legs.flatMap((leg, i) => (leg.branch === branch ? [{ ...leg, i }] : []));
    for (const [place, span] of scheduleMovements(journey, own).entries()) {
      spans.set(own[place]?.i ?? 0, span);
    }
  }
  return legs.map((_, i) => spans.get(i) as Span);
}

const at = (date: HistoricalDate, calendar: Calendar): Dating => ({
  ...{ first: date, last: date, approximate: false, calendar },
});
