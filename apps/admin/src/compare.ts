import type {
  CampaignQuery,
  DisputeQuery,
  EntityCardQuery,
  EntityKind,
  EventQuery,
  PlaceNameQuery,
  ResourceQuery,
  RouteQuery,
  WarQuery,
} from '@histograph/contracts/panel';
import type { HistoricalDate } from '@histograph/domain';
import { formatDate, formatDating } from '@histograph/map/text';
import type { Change, ChangeOf } from './change.ts';
import t from './i18n/es.json';
import type { Years } from './some-years.tsx';
import { formatPeriod, formatPoint, languageName } from './years.ts';

export type Colour = { hue: number; shade: number };
/** Several lines are a list. Null if there is nothing. */
export type Value = string | Colour | null;
export interface Row {
  label: string;
  before: Value;
  after: Value;
}
type Entity = NonNullable<EntityCardQuery['entity']>;
/** What the map has now of what a change is about. Null if it is not there. */
export interface Found {
  entity?: Entity | null;
  /** The one that stays in a merge. */
  into?: Entity | null;
  dispute?: DisputeQuery['dispute'];
  placeName?: PlaceNameQuery['placeName'];
  route?: RouteQuery['route'];
  resource?: ResourceQuery['resource'];
  event?: EventQuery['event'];
  war?: WarQuery['war'];
  campaign?: CampaignQuery['campaign'];
}

const amounts = new Intl.NumberFormat('es');
const areas = new Intl.NumberFormat('es', { maximumFractionDigits: 0 });
export const formatKm2 = (km2: number) => `${areas.format(km2)} km²`;
const period = ({ from, to }: Years) => formatPeriod(from, to);
const lines = (list: string[]): string | null => list.join('\n') || null;
const some = (years: Years, whole: Years) =>
  years.from === whole.from && years.to === whole.to ? '' : `, ${period(years)}`;

/** The parts of some years that a list, in order of time, has and the ones that it does not. */
export function divide<One extends Years>(
  { from, to }: Years,
  list: readonly One[],
): (Years & { one: One | null })[] {
  const parts: (Years & { one: One | null })[] = [];
  let next = from;
  for (const one of list) {
    const [first, last] = [Math.max(one.from, next), Math.min(one.to, to)];
    if (first > last) continue;
    if (first > next) parts.push({ from: next, to: first - 1, one: null });
    parts.push({ from: first, to: last, one });
    next = last + 1;
  }
  if (next <= to) parts.push({ from: next, to, one: null });
  return parts;
}

export const without = (list: readonly Years[], { from, to }: Years): Years[] =>
  list.flatMap((one) =>
    one.to < from || one.from > to
      ? [one]
      : [
          { from: one.from, to: from - 1 },
          { from: to + 1, to: one.to },
        ].filter((rest) => rest.from <= rest.to),
  );
/** With the ones that touch as one. */
export function join(list: readonly Years[]): Years[] {
  const joined: Years[] = [];
  for (const { from, to } of [...list].sort((a, b) => a.from - b.from)) {
    const last = joined.at(-1);
    if (last && from <= last.to + 1) last.to = Math.max(last.to, to);
    else joined.push({ from, to });
  }
  return joined;
}

/** A row for each thing that either of the two says. */
function rowsOf<Thing>(
  before: Thing | null | undefined,
  after: Thing | null,
  read: (thing: Thing) => [label: string, value: Value][],
): Row[] {
  const [old, fresh] = [before ? read(before) : [], after ? read(after) : []];
  const find = (list: [string, Value][], label: string) =>
    list.find(([one]) => one === label)?.[1] ?? null;
  const labels = new Set([...fresh, ...old].map(([label]) => label));
  return [...labels].map((label) => ({
    label,
    before: find(old, label),
    after: find(fresh, label),
  }));
}
const isNothing = ({ before, after }: Row) => before === null && after === null;
export const isSame = ({ before, after }: Row) => JSON.stringify(before) === JSON.stringify(after);

/** A line can move without changing anything else that the table says. */
function withShape(rows: Row[], label: string, before: unknown, after: unknown): Row[] {
  if (!before || !after || JSON.stringify(before) === JSON.stringify(after)) return rows;
  return rows.map((row) =>
    row.label === label && isSame(row) ? { ...row, after: `${row.after} (${t.otherShape})` } : row,
  );
}

/** What a change does to what the map has now, one thing in each row. */
export function compare(change: Change, found: Found): Row[] {
  return rowsOfChange(change, found).filter((row) => !isNothing(row));
}

function rowsOfChange(change: Change, found: Found): Row[] {
  switch (change.__typename) {
    case 'StateChange':
      return [...newNames(change), ...compareBorders(change, found.entity)];
    case 'CityChange':
      return [...newNames(change), ...compareCity(change, found.entity)];
    case 'NameChange':
      return compareNames(change, found.entity);
    case 'RelationChange':
      return compareRelation(change, found.entity);
    case 'StagesChange':
      return compareStages(change, found.entity);
    case 'KindChange': {
      const kind = found.entity?.kind;
      const name = (one: EntityKind, isCulture = false) =>
        isCulture ? t.culture : t.kinds[one].name;
      return [
        {
          label: t.whatItIs,
          before: kind ? name(kind, found.entity?.isCulture) : null,
          after: name(change.isRegion ? 'REGION' : 'POLITY', change.isCulture),
        },
      ];
    }
    case 'DescriptionChange':
      return [
        {
          label: t.descriptionTitle,
          before: found.entity?.description ?? null,
          after: change.description,
        },
      ];
    case 'ColourChange':
      return [{ label: t.colour, before: found.entity?.colour ?? null, after: change.colour }];
    case 'MergeChange':
      return compareMerge(change, found);
    case 'DisputeChange':
      return compareDispute(change, found.dispute);
    case 'PlaceNameChange':
      return comparePlaceName(change, found.placeName);
    case 'RouteChange':
      return compareRoute(change, found.route);
    case 'ResourceChange':
      return compareResource(change, found.resource);
    case 'EventChange':
      return compareEvent(change, found.event);
    case 'WarChange':
      return compareWar(change, found.war);
    case 'CampaignChange':
      return compareCampaign(change, found.campaign);
  }
}

const newNames = (change: ChangeOf<'StateChange' | 'CityChange'>): Row[] =>
  change.slug || change.addedBy
    ? []
    : [
        { label: t.spanishName, before: null, after: change.name },
        { label: t.englishName, before: null, after: change.englishName },
        { label: 'Wikidata', before: null, after: change.wikidataId },
        ...(change.__typename === 'StateChange' && change.isCulture
          ? [{ label: t.whatItIs, before: null, after: t.culture }]
          : []),
        { label: t.descriptionTitle, before: null, after: change.newDescription },
      ];

type Borders = Pick<Entity['territories'][number], 'areaKm2' | 'borderPrecision'>;
const borders = ({ areaKm2, borderPrecision }: Borders) =>
  `${formatKm2(areaKm2)}\n${t.precisions[borderPrecision]}`;
const compareBorders = (change: ChangeOf<'StateChange'>, entity?: Entity | null): Row[] =>
  divide(change, entity?.territories ?? []).map(({ one, ...years }) => ({
    label: period(years),
    before: one && borders(one),
    after: borders(change),
  }));

type Life = NonNullable<Entity['city']> & Years;
function compareCity(change: ChangeOf<'CityChange'>, entity?: Entity | null): Row[] {
  const { firstYear, lastYear, city } = entity ?? {};
  const isThere = city && typeof firstYear === 'number' && typeof lastYear === 'number';
  return rowsOf<Life>(
    isThere ? { ...city, from: firstYear, to: lastYear } : null,
    change,
    (one) => [
      [t.years, period(one)],
      [t.place, formatPoint(one)],
      [t.since, t.sinces[one.since]],
    ],
  );
}

function compareNames(change: ChangeOf<'NameChange'>, entity?: Entity | null): Row[] {
  const { newName, newEnglishName, isGeneral } = change;
  if (isGeneral) {
    return [
      { label: t.languages.es, before: newName && (entity?.name ?? null), after: newName },
      {
        label: t.languages.en,
        before: newEnglishName && (entity?.englishName ?? null),
        after: newEnglishName,
      },
    ];
  }
  return [['es', newName] as const, ['en', newEnglishName] as const].flatMap(
    ([language, after]) => {
      if (!after) return [];
      const names = (entity?.names ?? [])
        .filter((one) => one.language === language)
        .map(({ name, from, to }) => ({
          ...{ name, from: from ?? Number.NEGATIVE_INFINITY },
          to: to ?? Number.POSITIVE_INFINITY,
        }));
      return divide(change, names).map(({ one, ...years }) => ({
        label: `${t.languages[language]}, ${period(years)}`,
        before: one?.name ?? null,
        after,
      }));
    },
  );
}

function compareRelation(change: ChangeOf<'RelationChange'>, entity?: Entity | null): Row[] {
  const { typeCode, typeName, objectSlug, objectName, holds, from, to } = change;
  const same = (entity?.relations ?? []).filter((one) => one.typeCode === typeCode && !one.inverse);
  const own = same.filter((one) => one.entity.slug === objectSlug);
  const rest = without(own, change);
  const rows = [
    {
      label: `${typeName} ${objectName}`,
      before: lines(join(own).map(period)),
      after: lines(join(holds ? [...rest, { from, to }] : rest).map(period)),
    },
  ];
  // A city is in one state at a time.
  if (typeCode !== 'located_in' || !holds) return rows;
  const others = new Map(
    same
      .filter((one) => one.entity.slug !== objectSlug && one.from <= to && one.to >= from)
      .map((one) => [one.entity.slug, one.entity.name]),
  );
  for (const [slug, name] of others) {
    const its = same.filter((one) => one.entity.slug === slug);
    rows.push({
      label: `${typeName} ${name}`,
      before: lines(join(its).map(period)),
      after: lines(join(without(its, change)).map(period)),
    });
  }
  return rows;
}

type Stages = Omit<Entity['stages'][number], 'citation'>[];
function compareStages(change: ChangeOf<'StagesChange'>, entity?: Entity | null): Row[] {
  // The same name can come back, as the Republic in France.
  const read = (stages: Stages): [string, string][] => {
    const times = new Map<string, number>();
    return stages.map(({ name, englishName, parent, description, ...years }) => {
      const time = (times.get(name) ?? 0) + 1;
      times.set(name, time);
      const outer = parent === null ? '' : `\n${t.inside} ${stages[parent]?.name}`;
      const text = description ? `\n${description}` : '';
      return [
        time > 1 ? `${name} (${time})` : name,
        `${period(years)}\n${englishName}${outer}${text}`,
      ];
    });
  };
  return rowsOf<Stages>(entity?.stages, change.stages, read);
}

function compareMerge({ name, intoName }: ChangeOf<'MergeChange'>, { entity, into }: Found): Row[] {
  const life = (one: Entity | null | undefined): Years[] => join(one?.territories ?? []);
  const [leaves, stays] = [life(entity), life(into)];
  return [
    { label: name, before: lines(leaves.map(period)), after: `${t.stageOf} ${intoName}` },
    {
      label: intoName,
      before: lines(stays.map(period)),
      after: lines(join([...leaves, ...stays]).map(period)),
    },
  ];
}

type Dispute = Omit<NonNullable<DisputeQuery['dispute']>, 'borders'>;
function compareDispute(
  change: ChangeOf<'DisputeChange'>,
  now: DisputeQuery['dispute'] | undefined,
): Row[] {
  const { disputeName: name, disputeEnglishName: englishName, holds } = change;
  const rows = rowsOf<Dispute>(now, holds ? { ...change, name, englishName } : null, (one) => [
    [t.spanishName, one.name],
    [t.englishName, one.englishName],
    [t.years, period(one)],
    [
      t.parties,
      lines(
        one.parties.map((party) => `${party.name}: ${t.partyRoles[party.role]}${some(party, one)}`),
      ),
    ],
    [t.disputedLand, t.drawnLand],
  ]);
  return withShape(rows, t.disputedLand, now?.borders, change.borders);
}

type PlaceName = Omit<NonNullable<PlaceNameQuery['placeName']>, 'usedBySlug'>;
function comparePlaceName(
  change: ChangeOf<'PlaceNameChange'>,
  now: PlaceNameQuery['placeName'] | undefined,
): Row[] {
  const { placeKind: kind, placeName: name, placeEnglishName: englishName, holds } = change;
  return rowsOf<PlaceName>(now, holds ? { ...change, kind, name, englishName } : null, (one) => [
    [t.placeNameKind, t.placeNameKinds[one.kind]],
    [t.spanishName, one.name],
    [t.englishName, one.englishName || null],
    [t.years, period(one)],
    [t.place, formatPoint(one)],
    [t.usedByShort, one.usedByName],
    [t.refersToShort, one.refersToName],
  ]);
}

type Route = NonNullable<RouteQuery['route']>;
const describeLeg = ({ medium, certainty, direction, importance }: Route['legs'][number]) =>
  [
    ...[t.legMediums[medium], t.legCertainties[certainty], t.legDirections[direction]],
    t.legImportances[importance as 1 | 2 | 3],
  ]
    .join(', ')
    .toLowerCase();
type Kept = { journey: boolean; calendar: 'JULIAN' | 'GREGORIAN' };
/** What it has besides how it is drawn: its branch, its stage, its dates and its source. */
const describeTrip = (
  { branch, stage, departed, arrived, source }: Route['legs'][number],
  { calendar }: Kept,
) =>
  [
    ...[branch, stage],
    departed &&
      arrived &&
      formatDating({
        ...{ first: departed, last: arrived, approximate: false },
        calendar: calendar === 'JULIAN' ? 'julian' : 'gregorian',
      }),
    source?.title,
  ]
    .filter(Boolean)
    .map((text) => `, ${text}`)
    .join('');
function compareRoute(
  change: ChangeOf<'RouteChange'>,
  now: RouteQuery['route'] | undefined,
): Row[] {
  const { routeKind: kind, routeName: name, routeEnglishName: englishName, holds } = change;
  const next = {
    ...{ ...change, kind, name, englishName, description: change.routeDescription },
    ...{ subtype: change.routeSubtype, subtypeName: change.routeSubtypeName },
    calendar: change.routeCalendar,
  };
  const rows = rowsOf<Route>(now, holds ? next : null, (one) => [
    [t.routeKind, t.routeKinds[one.kind]],
    [t.routeSubtype, one.subtypeName],
    [t.otherKinds, lines(one.otherKinds.map((other) => t.routeKinds[other])) || null],
    [t.spanishName, one.name],
    [t.englishName, one.englishName || null],
    [
      t.goods,
      lines(
        one.goods.map(({ name, direction, leg }) =>
          [
            name,
            leg !== null && `${t.leg.toLowerCase()} ${leg}`,
            direction !== 'NONE' && t.goodDirections[direction].toLowerCase(),
          ]
            .filter(Boolean)
            .join(', '),
        ),
      ) || null,
    ],
    [
      t.figures,
      lines(
        one.figures.map(
          ({ quantity, unit, source, ...years }) =>
            `${amounts.format(quantity)} ${unit}${some(years, one)}${source ? `, ${source.title}` : ''}`,
        ),
      ) || null,
    ],
    [t.causesOfRoute, one.causes.map((cause) => t.causes[cause]).join(', ') || null],
    [t.routeWar, one.ofWarName],
    [t.parentRoute, one.parentName],
    [t.import.fields.description, one.description || null],
    [t.years, period(one)],
    [t.howItWas, one.journey ? t.isJourney : one.legs.length ? t.isInUse : t.gathers],
    [
      t.participants,
      lines(
        one.states.map(
          (state) =>
            state.name +
            (state.role ? ` (${t.participantRoles[state.role].toLowerCase()})` : '') +
            some(state, one),
        ),
      ),
    ],
    [
      t.legs,
      lines(
        one.legs.map(
          (leg, i) =>
            `${t.leg} ${i + 1}${leg.departed ? '' : some(leg, one)}${describeTrip(leg, one)}: ${describeLeg(leg)}`,
        ),
      ) || null,
    ],
    [
      t.stops,
      lines(
        one.stops.map(({ name, role, date, isNamed, longitude, latitude }) =>
          [
            name,
            t.stopRoles[role].toLowerCase(),
            date && formatDate(date),
            isNamed && formatPoint({ longitude: longitude ?? 0, latitude: latitude ?? 0 }),
          ]
            .filter(Boolean)
            .join(', '),
        ),
      ) || null,
    ],
  ]);
  const shape = (one?: Pick<Route, 'legs'> | null) => one?.legs.map(({ line }) => line);
  return withShape(rows, t.legs, shape(now), shape(change));
}

type Resource = NonNullable<ResourceQuery['resource']>;
function compareResource(
  { holds, proposed }: ChangeOf<'ResourceChange'>,
  now: ResourceQuery['resource'] | undefined,
): Row[] {
  return rowsOf<Resource>(now, holds ? proposed : null, (one) => [
    [t.resourceKind, t.resourceKinds[one.kind]],
    [t.resourceTitle, one.title],
    [t.webAddress, one.url],
    [t.resourceCards, lines(one.entities.map(({ name }) => name))],
    [t.authorsShort, one.authors],
    [t.publisherShort, one.publisher],
    [t.minutesShort, one.minutes === null ? null : String(one.minutes)],
    ['DOI', one.doi],
    ['ISBN', one.isbn],
    [t.licenceShort, one.licence],
    [t.publicationYearShort, one.year === null ? null : String(one.year)],
    [t.language, one.language && languageName(one.language)],
    [
      t.resourceYears,
      one.from !== null && one.to !== null ? formatPeriod(one.from, one.to) : t.allCardYears,
    ],
    [t.resourcePosition, one.position === null ? null : String(one.position)],
  ]);
}

type Dated = Pick<NonNullable<WarQuery['war']>, 'first' | 'last' | 'approximate' | 'calendar'>;
function dating({ first, last, approximate, calendar }: Dated): string {
  const key = calendar === 'JULIAN' ? 'julian' : 'gregorian';
  const text = formatDating({ first, last, approximate, calendar: key });
  // A whole year is the same one in both.
  return first.month === null && last.month === null ? text : `${text}\n${t.calendars[key]}`;
}

type Event = NonNullable<EventQuery['event']>;
function compareEvent(
  change: ChangeOf<'EventChange'>,
  now: EventQuery['event'] | undefined,
): Row[] {
  const { eventKind: kind, eventName: name, eventEnglishName: englishName, holds } = change;
  return rowsOf<Event>(now, holds ? { ...change, kind, name, englishName } : null, (one) => [
    [
      t.eventKind,
      [t.eventKinds[one.kind], ...one.forms.map((form) => t.battleForms[form])].join(', '),
    ],
    [t.spanishName, one.name],
    [t.englishName, one.englishName || null],
    [t.date, dating(one)],
    [t.place, formatPoint(one)],
    [t.kinds.CITY.name, one.cityName],
    [t.war, one.ofWarName],
    [t.eventKinds.SIEGE, one.ofSiegeName],
    [
      t.participants,
      lines(
        one.participants.map(
          ({ name, role, leaders, won }) =>
            `${name}: ${[t.eventRoles[role], leaders, won && t.wonMark].filter(Boolean).join(', ')}`,
        ),
      ),
    ],
    [t.result, one.result || null],
  ]);
}

type War = NonNullable<WarQuery['war']>;
function compareWar(change: ChangeOf<'WarChange'>, now: WarQuery['war'] | undefined): Row[] {
  const { warKind: kind, warName: name, warEnglishName: englishName, holds } = change;
  const date = (label: string, day: HistoricalDate | null) =>
    day && `${label.toLowerCase()}: ${formatDate(day)}`;
  return rowsOf<War>(now, holds ? { ...change, kind, name, englishName } : null, (one) => [
    [t.warKind, t.warKinds[one.kind]],
    [t.spanishName, one.name],
    [t.englishName, one.englishName || null],
    [t.date, dating(one)],
    [t.largerWarShort, one.parentName],
    ...one.sides.map(({ name, won, members }, i): [string, Value] => [
      `${t.side} ${i + 1}`,
      [
        won ? `${name} (${t.wonMark})` : name,
        ...members.map((member) =>
          [member.name, date(t.joined, member.joined), date(t.withdrew, member.withdrew)]
            .filter(Boolean)
            .join(', '),
        ),
      ].join('\n'),
    ]),
    [t.result, one.result || null],
  ]);
}

type Campaign = NonNullable<CampaignQuery['campaign']>;
function compareCampaign(
  change: ChangeOf<'CampaignChange'>,
  now: CampaignQuery['campaign'] | undefined,
): Row[] {
  const { campaignName: name, campaignEnglishName: englishName, holds } = change;
  const rows = rowsOf<Campaign>(now, holds ? { ...change, name, englishName } : null, (one) => [
    [t.spanishName, one.name],
    [t.englishName, one.englishName || null],
    [t.date, dating(one)],
    [t.war, one.ofWarName],
    [t.side, one.sideName],
    [t.leadersShort, one.leaders || null],
    [
      t.movements,
      lines(
        one.movements.map(({ name, medium, departed, arrived, source }, i) =>
          [
            name || `${t.movement} ${i + 1}`,
            formatDating({
              ...{ first: departed, last: arrived, approximate: false },
              calendar: one.calendar === 'JULIAN' ? 'julian' : 'gregorian',
            }),
            t.legMediums[medium].toLowerCase(),
            source?.title,
          ]
            .filter(Boolean)
            .join(', '),
        ),
      ),
    ],
    [t.campaignEvents, lines(one.events.map(({ name }) => name))],
    [t.result, one.result || null],
  ]);
  const shape = (one?: Pick<Campaign, 'movements'> | null) =>
    one?.movements.map(({ line }) => line);
  return withShape(rows, t.movements, shape(now), shape(change));
}
