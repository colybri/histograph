import { dateOfDay, daysOf } from '@histograph/domain';
import { describe, expect, it } from 'vitest';
import type { Campaign, HistoricalEvent, Leg, Route, War } from '../src/data.ts';
import {
  addMonths,
  advance,
  campaignsOf,
  coloursOf,
  dateIn,
  doneBy,
  eventsOf,
  groupsOf,
  headsOf,
  marchOf,
  marchOfRoute,
  secondsFor,
  sideOf,
  toGrain,
  wholeOf,
} from '../src/march.ts';

const date = (year: number, month: number | null = null, day: number | null = null) => ({
  ...{ year, month, day },
});
it('puts the heads of a leg at the ends that it reaches', () => {
  const east: [number, number][] = [
    [0, 0],
    [1, 0],
    [2, 0],
  ];
  expect(headsOf(east, 'none')).toEqual([]);
  expect(headsOf(east, 'forward')).toEqual([{ point: [2, 0], bearing: 90 }]);
  expect(headsOf(east, 'backward')).toEqual([{ point: [0, 0], bearing: -90 }]);
  expect(headsOf(east, 'both').map(({ point }) => point)).toEqual([
    [2, 0],
    [0, 0],
  ]);
});

const dating = (first = date(-217), last = date(-200)) => ({
  ...{ first, last, approximate: false, calendar: 'julian' as const },
});

it('draws the part of a line that an army has done, and where it goes', () => {
  const line: [number, number][] = [
    [0, 0],
    [10, 0],
    [10, 10],
  ];
  expect(advance(line, 0)).toBeNull();
  expect(advance(line, 1)?.line).toEqual(line);
  expect(advance(line, 1)?.bearing).toBeCloseTo(0);
  const half = advance(line, 0.25);
  expect(half?.line).toHaveLength(2);
  expect(half?.line[1]?.[0]).toBeCloseTo(5, 1);
  expect(half?.bearing).toBeCloseTo(90);
  // Down to the south-west.
  const down = advance([line[2] ?? [0, 0], [0, 0]], 1);
  expect(down?.bearing).toBeLessThan(-90);
});

it('says how much of a movement is done, also if it took a day', () => {
  expect(doneBy({ start: 10, end: 19 }, 9)).toBe(0);
  expect(doneBy({ start: 10, end: 19 }, 14)).toBe(0.5);
  expect(doneBy({ start: 10, end: 19 }, 30)).toBe(1);
  expect(doneBy({ start: 10, end: 10 }, 10)).toBe(1);
});

it('goes by months without leaving them', () => {
  const [day] = daysOf(dating(date(1453, 1, 31), date(1453, 1, 31)));
  const months = (count: number) => dateOfDay(addMonths(dating(), day, count), 'julian');
  expect(months(1)).toEqual(date(1453, 2, 28));
  expect(months(-1)).toEqual(date(1452, 12, 31));
  expect(months(12)).toEqual(date(1454, 1, 31));
});

it('stays in the years of what it plays', () => {
  // The first day of the year of the map is of the one before in the Julian calendar.
  const whole = dating(date(1500), date(1501));
  const [first, last] = daysOf(whole);
  expect(dateOfDay(first, 'julian').year).toBe(1499);
  expect(dateIn(whole, first)).toEqual(date(1500, 1, 1));
  expect(dateIn(whole, last).year).toBe(1501);
});

it('is not more exact than its sources', () => {
  const event = (slug: string, first: ReturnType<typeof date>) =>
    ({ slug, ...dating(first, first) }) as HistoricalEvent;
  const war = { slug: 'war', ...dating() } as War;
  expect(marchOf(war, [], [event('a', date(-215))]).grain).toBe('year');
  expect(marchOf(war, [], [event('a', date(-215, 8))]).grain).toBe('month');
  const march = marchOf(war, [], [event('a', date(-215)), event('b', date(-215, 8, 2))]);
  expect(march.grain).toBe('day');
  expect([...march.events]).toEqual(['a', 'b']);
  expect(toGrain(date(-215, 8, 2), 'month')).toEqual(date(-215, 8));
});

it('plays neither too fast nor too slowly', () => {
  expect(secondsFor(30)).toBe(8);
  expect(secondsFor(800)).toBe(20);
  expect(secondsFor(100_000)).toBe(60);
});

it('finds what is part of a war, and the side of its campaigns in the larger one', () => {
  const side = (name: string, state: string) => ({ name, won: false, members: [{ state }] });
  const wars = [
    { slug: 'punic', parent: null, sides: [side('Roma', 'rome'), side('Cartago', 'carthage')] },
    {
      ...{ slug: 'second', parent: 'punic' },
      sides: [side('Cartagineses', 'carthage'), side('Romanos', 'rome'), side('Otros', 'x')],
    },
  ] as unknown as War[];
  const [punic, second] = wars as [War, War];
  const campaign = (slug: string, war: string | null, number: number | null, events: string[]) =>
    ({ slug, war, side: number, events }) as Campaign;
  const italy = campaign('italy', 'second', 1, ['cannae']);
  const alone = campaign('alone', null, null, []);
  expect(campaignsOf([italy, alone], wars, punic)).toEqual([italy]);
  expect(sideOf(italy, wars)).toBe(1);
  expect(sideOf(italy, wars, second)).toBe(1);
  expect(sideOf(italy, wars, punic)).toBe(2);
  expect(sideOf(campaign('x', 'second', 3, []), wars, punic)).toBe(0);
  expect(sideOf(alone, wars, punic)).toBe(0);
  const events = [
    { slug: 'cannae', war: null },
    { slug: 'zama', war: 'second' },
    { slug: 'actium', war: null },
  ] as HistoricalEvent[];
  expect(eventsOf(events, wars, punic, [italy]).map(({ slug }) => slug)).toEqual([
    'cannae',
    'zama',
  ]);
});

describe('a route', () => {
  const leg = (part: Partial<Leg>) => ({ branch: null, stage: null, trip: null, ...part }) as Leg;
  const trip = (departed: number, arrived: number) => {
    const [start, end] = daysOf(dating(date(departed), date(arrived)));
    return { departed: date(departed), arrived: date(arrived), start, end };
  };

  it('plays from the first one that left to the last one that arrived', () => {
    const legs = [leg({ trip: trip(200, 900) }), leg({ trip: trip(-250, 100) })];
    const route = { slug: 'budismo', calendar: 'julian', legs } as Route;
    expect(marchOfRoute(route)).toMatchObject({
      ...{ slug: 'budismo', isRoute: true, grain: 'year' },
      dating: { first: date(-250), last: date(900), calendar: 'julian' },
    });
    expect(marchOfRoute({ ...route, legs: [leg({})] })).toBeNull();
  });

  it('takes the legs of the ones that are part of it, each with the colour of its part', () => {
    const route = (slug: string, parent: string | null, legs: Leg[] = []) =>
      ({
        slug,
        parent,
        legs,
        stops: [],
        journey: legs.length > 0,
        calendar: 'julian',
      }) as unknown as Route;
    const [first, second] = [leg({ trip: trip(100, 110) }), leg({ trip: trip(105, 130) })];
    const all = [
      route('voyages', null),
      ...[
        route('one', 'voyages', [first]),
        route('two', 'voyages'),
        route('ship', 'two', [second]),
      ],
      // They go round, which the API does not let them do.
      ...[route('chicken', 'egg'), route('egg', 'chicken')],
    ];
    const [voyages, , , , chicken] = all as [Route, Route, Route, Route, Route];
    const whole = wholeOf(voyages, all);
    expect(whole).toMatchObject({ legs: [first, second], journey: true });
    expect(marchOfRoute(whole)?.dating).toMatchObject({ first: date(100), last: date(130) });
    expect([...coloursOf(voyages, all)]).toEqual([
      ['one', 1],
      ['two', 2],
      ['ship', 2],
    ]);
    expect(wholeOf(chicken, all).legs).toEqual([]);
  });

  it('tells apart its branches, or its stages without them', () => {
    const staged = [leg({ stage: 'Ida' }), leg({ stage: 'Vuelta' }), leg({ stage: 'Ida' })];
    expect(groupsOf({ legs: staged })).toEqual({ by: 'stage', names: ['Ida', 'Vuelta'] });
    expect(groupsOf({ legs: [...staged, leg({ branch: 'Francés' })] })).toEqual({
      ...{ by: 'branch', names: ['Francés'] },
    });
    expect(groupsOf({ legs: [leg({ stage: 'Ida' })] })).toBeNull();
    expect(groupsOf({ legs: [leg({})] })).toBeNull();
  });
});
