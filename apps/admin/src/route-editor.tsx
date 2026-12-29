import {
  operations,
  type RouteKind,
  type RouteSubtypesQuery,
  type RoutesQuery,
} from '@histograph/contracts/panel';
import { type Calendar, scheduleLegs, usualCalendar } from '@histograph/domain';
import { type Line, LineMap, readLines } from '@histograph/map/editor';
import { useEffect, useMemo, useState } from 'react';
import { ApiError, ask } from './api.ts';
import { useBefore } from './before.ts';
import type { ChangeOf } from './change.ts';
import { ChangeForm, DescriptionField, TILES_URL, YearsFields } from './change-form.tsx';
import { type Entity, EntityPicker } from './entity-picker.tsx';
import { ErrorMessage, Field, Fold, useAction } from './form.tsx';
import t from './i18n/es.json';
import { toPlace } from './point-fields.tsx';
import {
  CAUSES,
  type Cause,
  type Figure,
  FiguresFields,
  type Good,
  GoodsFields,
  ParentPicker,
  readFigures,
  readGoods,
  writeGoods,
} from './route-details.tsx';
import {
  alike,
  type Leg,
  LegFields,
  newKey,
  type Participant,
  ParticipantFields,
  PLAIN,
  readLegs,
  readParticipants,
  readStops,
  type Stop,
  StopFields,
} from './route-parts.tsx';
import { ROUTE_CLASSES } from './route-subtypes.tsx';
import { PasteGeojson } from './shape-fields.tsx';
import { isOut, type Years } from './some-years.tsx';
import { useWars, WarDates, WarPicker } from './war-picker.tsx';
import { formatYear } from './years.ts';

const KINDS: RouteKind[] = [...ROUTE_CLASSES, 'RIVER'];

/** The classes whose routes advance more often than not. */
const JOURNEYS: RouteKind[] = ['MILITARY', 'EXPLORATION', 'MIGRATION'];

const readCalendar = (calendar: 'JULIAN' | 'GREGORIAN'): Calendar =>
  calendar === 'JULIAN' ? 'julian' : 'gregorian';
/** What a city or a site says by itself. */
const NO_PLACE = { name: null, longitude: null, latitude: null };
type Links = Pick<ChangeOf<'RouteChange'>, 'parentSlug' | 'parentName' | 'ofWarSlug' | 'ofWarName'>;
const readParent = ({ parentSlug, parentName }: Links): Entity | null =>
  parentSlug ? { slug: parentSlug, name: parentName ?? '' } : null;
const readWar = ({ ofWarSlug, ofWarName }: Links): Entity | null =>
  ofWarSlug ? { slug: ofWarSlug, name: ofWarName ?? '' } : null;
const toYears = (years: Years | null) => years ?? { from: null, to: null };
const used = (names: string[]) => [...new Set(names.filter(Boolean))];

/** A route or a river: one or several lines with their years, and its states. */
export function RouteEditor({ change }: { change: ChangeOf<'RouteChange'> | null }) {
  const readOnly = change !== null && !change.editable;
  const before = useBefore();
  const [routes, setRoutes] = useState<RoutesQuery['routes']>([]);
  /** Nothing for a new one. */
  const [slug, setSlug] = useState(change?.slug ?? '');
  const [kind, setKind] = useState<RouteKind>(change?.routeKind ?? 'TRADE');
  const [subtypes, setSubtypes] = useState<RouteSubtypesQuery['routeSubtypes']>([]);
  const [subtype, setSubtype] = useState(change?.routeSubtype ?? '');
  const [otherKinds, setOtherKinds] = useState<RouteKind[]>(change?.otherKinds ?? []);
  const [name, setName] = useState(change?.routeName ?? '');
  const [englishName, setEnglishName] = useState(change?.routeEnglishName ?? '');
  const [description, setDescription] = useState(change?.routeDescription ?? '');
  const [holds, setHolds] = useState(change?.holds ?? true);
  const [from, setFrom] = useState(change?.from ?? 1);
  const [to, setTo] = useState(change?.to ?? 100);
  const [legs, setLegs] = useState<Leg[]>(() => (change ? readLegs(change) : []));
  const [journey, setJourney] = useState(change?.journey ?? false);
  /** It only puts other routes together, so it has no legs of its own. */
  const [gathers, setGathers] = useState(change !== null && !change.legs.length);
  const [goods, setGoods] = useState<Good[]>(() => (change ? readGoods(change, legs) : []));
  const [figures, setFigures] = useState<Figure[]>(() => (change ? readFigures(change) : []));
  const [causes, setCauses] = useState<Cause[]>(change?.causes ?? []);
  const [parent, setParent] = useState<Entity | null>(() => (change ? readParent(change) : null));
  const { wars } = useWars();
  const [war, setWar] = useState<Entity | null>(() => (change ? readWar(change) : null));
  const is = (one: RouteKind) => kind === one || otherKinds.includes(one);
  /** Nothing for the one that sources use at that time. */
  const [chosenCalendar, setCalendar] = useState<Calendar | null>(
    change && readCalendar(change.routeCalendar),
  );
  const [participants, setParticipants] = useState<Participant[]>(() =>
    change ? readParticipants(change) : [],
  );
  /** The name that someone is writing. */
  const [someone, setSomeone] = useState('');
  const [stops, setStops] = useState<Stop[]>(() => (change ? readStops(change) : []));
  const [mapError, setMapError] = useState('');
  const { error, run } = useAction();
  const lines = useMemo(() => legs.map(({ line }) => line), [legs]);
  const drawn = useMemo(
    () => ({ legs, participants, stops, goods, figures }),
    [legs, participants, stops, goods, figures],
  );
  const whole = { from, to };
  const how = gathers ? 'gathers' : journey ? 'isJourney' : 'isInUse';
  const calendar =
    chosenCalendar ?? usualCalendar(legs[0]?.departed ?? { year: from, month: null, day: null });
  const start = { year: from, month: null, day: null };
  const trips = legs.map(({ branch, departed, arrived }) => ({
    branch: branch.trim(),
    departed: departed ?? start,
    arrived: arrived ?? departed ?? start,
  }));
  const hasMonth = [
    ...(journey ? trips.flatMap(({ departed, arrived }) => [departed, arrived]) : []),
    ...stops.flatMap(({ date }) => date ?? []),
  ].some(({ month }) => month !== null);
  // Only when the page opens.
  useEffect(() => {
    run(async () => {
      const [all, known] = await Promise.all([
        ask(operations.Routes, {}),
        ask(operations.RouteSubtypes, {}),
      ]);
      setRoutes(all.routes);
      setSubtypes(known.routeSubtypes);
    });
  }, []);

  /** It starts from what the map has, so that only what is wrong has to change. */
  const choose = (chosen: string) => {
    setSlug(chosen);
    if (!chosen) return setHolds(true);
    run(async () => {
      const { route } = await ask(operations.Route, { slug: chosen });
      if (!route) return;
      setKind(route.kind);
      setSubtype(route.subtype ?? '');
      setOtherKinds(route.otherKinds);
      setName(route.name);
      setEnglishName(route.englishName ?? '');
      setDescription(route.description ?? '');
      setFrom(route.from);
      setTo(route.to);
      const found = readLegs(route);
      setLegs(found);
      setGathers(!found.length);
      setGoods(readGoods(route, found));
      setFigures(readFigures(route));
      setCauses(route.causes);
      setParent(readParent(route));
      setWar(readWar(route));
      setParticipants(readParticipants(route));
      setStops(readStops(route));
      setJourney(route.journey);
      setCalendar(readCalendar(route.calendar));
    });
  };
  /**
   * They are like the last one, because most routes are the same all along. In a journey, each one
   * leaves when the one before arrives, until someone says something else.
   */
  const addLines = (added: Line[]) =>
    setLegs((all) => {
      const last = all.at(-1);
      const next = last?.arrived ?? null;
      return [
        ...all,
        ...added.map((line) => ({
          ...{ ...PLAIN, ...(last && alike(last)), key: newKey(), line },
          ...{ departed: next, arrived: next },
        })),
      ];
    });
  const editLeg = (key: number, edited: Partial<Leg>) =>
    setLegs((all) => all.map((one) => (one.key === key ? { ...one, ...edited } : one)));
  const editStop = (key: number, edited: Partial<Stop>) =>
    setStops((all) => all.map((one) => (one.key === key ? { ...one, ...edited } : one)));
  const addParticipant = (slug: string | null, name: string) =>
    setParticipants((all) =>
      all.some((one) => (slug ? one.slug === slug : !one.slug && one.name === name))
        ? all
        : [...all, { key: newKey(), slug, name, role: null, years: null }],
    );
  const addStop = (slug: string | null, name: string) =>
    setStops((all) => [
      ...all,
      {
        ...{ key: newKey(), slug, name, date: null, point: { longitude: '', latitude: '' } },
        role: all.length ? 'STOP' : 'ORIGIN',
      },
    ]);
  const chooseKind = (chosen: RouteKind) => {
    setKind(chosen);
    setSubtype('');
    setOtherKinds((all) => (chosen === 'RIVER' ? [] : all.filter((one) => one !== chosen)));
    // What someone has already drawn stays as it is.
    if (chosen === 'RIVER') {
      setJourney(false);
      setGathers(false);
    } else if (!legs.length) setJourney(JOURNEYS.includes(chosen));
  };

  return (
    <div className="editor">
      <ChangeForm
        change={change}
        label={t.newChanges.ruta}
        from={from}
        to={to}
        drawn={drawn}
        onSave={async (id, common) => {
          if (!gathers && !legs.length) throw new ApiError('NO_LEGS', 'No legs');
          if (!participants.length && kind !== 'RIVER')
            throw new ApiError('NO_ROUTE_STATES', 'No participants');
          const parts = [...(journey || gathers ? [] : legs), ...participants, ...figures];
          if (parts.some(({ years }) => isOut(years, whole)))
            throw new ApiError('ROUTE_YEARS', 'Years out of the route');
          if (journey) requireTrips(whole, trips, calendar);
          const kept = gathers ? [] : legs;
          if (stops.some(({ date }) => date && (date.year < from || date.year > to)))
            throw new ApiError('STOP_DATE', 'A stop out of the route');
          const input = {
            ...common,
            ...{ slug: slug || null, kind, name, englishName, description, holds },
            ...{ subtype: subtype || null, otherKinds, journey },
            calendar: calendar === 'julian' ? ('JULIAN' as const) : ('GREGORIAN' as const),
            // The goods have taken the place of `resource`.
            ...{ gathers, goods: writeGoods(goods, kept), resource: null },
            figures: figures.map(({ quantity, unit, years, source }) => ({
              ...{ quantity: Number(quantity), unit, source, ...toYears(years) },
            })),
            // What the class does not have stays out, although someone filled it in before.
            causes: is('MIGRATION') ? causes : [],
            war: is('MILITARY') ? (war?.slug ?? null) : null,
            parent: kind === 'RIVER' ? null : (parent?.slug ?? null),
            legs: kept.map(({ key, years, departed, arrived, direction, ...leg }, i) => ({
              ...leg,
              ...(journey
                ? {
                    ...{ from: null, to: null },
                    ...{ departed: trips[i]?.departed ?? null, arrived: trips[i]?.arrived ?? null },
                    direction: direction === 'BACKWARD' ? direction : ('FORWARD' as const),
                  }
                : { ...toYears(years), direction, departed: null, arrived: null }),
            })),
            states: participants.map(({ slug, name, role, years }) => ({
              ...{ slug, name: slug ? null : name },
              ...{ role, ...toYears(years) },
            })),
            stops: stops.map(({ role, slug, name, point, date }) => {
              if (slug) return { ...NO_PLACE, role, slug, date };
              const place = toPlace(point);
              if (!place) throw new ApiError('STOP_PLACE', 'A stop without a point');
              return { slug: null, role, name, date, longitude: place[0], latitude: place[1] };
            }),
          };
          return (await ask(operations.SaveRouteChange, { id, change: input })).saveRouteChange.id;
        }}
      >
        <ErrorMessage>{error || mapError}</ErrorMessage>
        <fieldset>
          <legend>{t.route}</legend>
          <label className="field">
            {t.whichRoute}
            <select value={slug} onChange={({ target }) => choose(target.value)}>
              <option value="">{t.newRoute}</option>
              {/* The one of an old change may no longer be on the map. */}
              {change?.slug && !routes.some((one) => one.slug === change.slug) && (
                <option value={change.slug}>{change.name}</option>
              )}
              {routes.map((one) => (
                <option key={one.slug} value={one.slug}>
                  {`${one.name} (${t.routeKinds[one.kind].toLowerCase()}, ${formatYear(one.from)} – ${formatYear(one.to)})`}
                </option>
              ))}
            </select>
          </label>
          {slug &&
            [true, false].map((value) => (
              <label key={String(value)} className="choice">
                <input
                  type="radio"
                  name="holds"
                  checked={holds === value}
                  onChange={() => setHolds(value)}
                />
                {value ? t.routeStays : t.routeGoes}
              </label>
            ))}
          <label className="field">
            {t.routeKind}
            <select value={kind} onChange={({ target }) => chooseKind(target.value as RouteKind)}>
              {KINDS.map((value) => (
                <option key={value} value={value}>
                  {t.routeKinds[value]}
                </option>
              ))}
            </select>
            <small>{t.routeKindHints[kind]}</small>
          </label>
          {kind !== 'RIVER' && (
            <>
              <label className="field">
                {t.optionalSubtype}
                <select value={subtype} onChange={({ target }) => setSubtype(target.value)}>
                  <option value="">{t.noSubtype}</option>
                  {subtypes
                    .filter((one) => one.kind === kind)
                    .map(({ code, name }) => (
                      <option key={code} value={code}>
                        {name}
                      </option>
                    ))}
                </select>
              </label>
              <fieldset>
                <legend>{t.howItWas}</legend>
                {(['isInUse', 'isJourney', 'gathers'] as const).map((value) => (
                  <label key={value} className="choice">
                    <input
                      type="radio"
                      name="journey"
                      checked={how === value}
                      onChange={() => {
                        setJourney(value === 'isJourney');
                        setGathers(value === 'gathers');
                      }}
                    />
                    {t[value]}
                  </label>
                ))}
                <small>{t[`${how}Hint`]}</small>
              </fieldset>
              <Fold
                title={t.otherKinds}
                summary={otherKinds.map((one) => t.routeKinds[one]).join(', ') || null}
              >
                <small>{t.otherKindsHint}</small>
                {ROUTE_CLASSES.filter((one) => one !== kind).map((one) => (
                  <label key={one} className="choice">
                    <input
                      type="checkbox"
                      checked={otherKinds.includes(one)}
                      onChange={({ target }) =>
                        setOtherKinds((all) =>
                          ROUTE_CLASSES.filter((other) =>
                            other === one ? target.checked : all.includes(other),
                          ),
                        )
                      }
                    />
                    {t.routeKinds[one]}
                  </label>
                ))}
              </Fold>
            </>
          )}
          <Field
            label={t.spanishName}
            name="routeName"
            maxLength={200}
            value={name}
            onChange={({ target }) => setName(target.value)}
          />
          <Field
            label={t.optionalEnglishName}
            name="routeEnglishName"
            maxLength={200}
            required={false}
            value={englishName}
            onChange={({ target }) => setEnglishName(target.value)}
          />
          <DescriptionField
            value={description}
            onChange={({ target }) => setDescription(target.value)}
          />
        </fieldset>
        <YearsFields from={from} to={to} onFrom={setFrom} onTo={setTo} />
        {is('MIGRATION') && (
          <fieldset>
            <legend>{t.causesOfRoute}</legend>
            {CAUSES.map((one) => (
              <label key={one} className="choice">
                <input
                  type="checkbox"
                  checked={causes.includes(one)}
                  onChange={({ target }) =>
                    setCauses((all) =>
                      CAUSES.filter((other) =>
                        other === one ? target.checked : all.includes(other),
                      ),
                    )
                  }
                />
                {t.causes[one]}
              </label>
            ))}
          </fieldset>
        )}
        {is('MILITARY') && (
          <>
            <WarPicker label={t.routeWar} none={t.noWar} wars={wars} war={war} onChoose={setWar} />
            <WarDates wars={wars} war={war} from={from} to={to} />
          </>
        )}
        {kind !== 'RIVER' && (
          <>
            <ParentPicker routes={routes} own={slug} parent={parent} onChoose={setParent} />
            <GoodsFields goods={goods} legs={gathers ? [] : legs} onGoods={setGoods} />
            <FiguresFields figures={figures} whole={whole} onFigures={setFigures} />
          </>
        )}
        {hasMonth && (
          <label className="field">
            {t.calendar}
            <select
              value={calendar}
              onChange={({ target }) => setCalendar(target.value as Calendar)}
            >
              <option value="julian">{t.calendars.julian}</option>
              <option value="gregorian">{t.calendars.gregorian}</option>
            </select>
            <small>{t.calendarHint}</small>
          </label>
        )}
        <fieldset>
          <legend>{t.participants}</legend>
          <EntityPicker
            kinds={['POLITY']}
            label={t.addRouteState}
            hint={t.routeStatesHint}
            entity={null}
            onChoose={({ slug, name }) => addParticipant(slug, name)}
          />
          <Field
            label={t.someone}
            name="someone"
            hint={t.someoneHint}
            maxLength={200}
            required={false}
            value={someone}
            onChange={({ target }) => setSomeone(target.value)}
          />
          <button
            type="button"
            className="secondary"
            disabled={!someone.trim()}
            onClick={() => {
              addParticipant(null, someone.trim());
              setSomeone('');
            }}
          >
            {t.addSomeone}
          </button>
        </fieldset>
        {participants.map((one) => (
          <ParticipantFields
            key={one.key}
            participant={one}
            whole={whole}
            onEdit={(edited) =>
              setParticipants((all) =>
                all.map((other) => (other.key === one.key ? { ...other, ...edited } : other)),
              )
            }
            onRemove={() => setParticipants((all) => all.filter(({ key }) => key !== one.key))}
          />
        ))}
        {gathers ? null : (
          <>
            <fieldset>
              <legend>{t.legs}</legend>
              <small>{journey ? t.journeyLegsHint : t.legsHint}</small>
              <p role="status">{legs.length ? `${t.legsDrawn} ${legs.length}.` : t.noLegs}</p>
              <PasteGeojson read={readLines} onPaste={addLines} wrong={t.wrongLines} />
            </fieldset>
            {legs.map((leg, i) => (
              <LegFields
                key={leg.key}
                place={i + 1}
                leg={leg}
                whole={whole}
                isRiver={kind === 'RIVER'}
                journey={journey}
                branches={used(legs.map(({ branch }) => branch))}
                stages={used(legs.map(({ stage }) => stage))}
                onEdit={(edited) => editLeg(leg.key, edited)}
                onCopy={
                  legs.length > 1
                    ? () =>
                        setLegs((all) =>
                          // Each one is of its own branch and stage.
                          all.map((one) => ({
                            ...{ ...one, ...alike(leg), branch: one.branch, stage: one.stage },
                          })),
                        )
                    : null
                }
                onEarlier={
                  journey && i > 0
                    ? () => setLegs((all) => all.toSpliced(i - 1, 2, leg, all[i - 1] ?? leg))
                    : null
                }
                onRemove={() => setLegs((all) => all.filter(({ key }) => key !== leg.key))}
              />
            ))}
          </>
        )}
        {kind !== 'RIVER' && (
          <>
            <fieldset>
              <legend>{t.stops}</legend>
              <small>{t.stopsHint}</small>
              <EntityPicker
                kinds={['CITY', 'SITE']}
                label={t.addStop}
                entity={null}
                onChoose={({ slug, name }) => addStop(slug, name)}
              />
              <button type="button" className="secondary" onClick={() => addStop(null, '')}>
                {t.addNamedStop}
              </button>
            </fieldset>
            {stops.map((stop, i) => (
              <StopFields
                key={stop.key}
                place={i + 1}
                stop={stop}
                legs={legs}
                from={from}
                onEdit={(edited) => editStop(stop.key, edited)}
                onEarlier={
                  i > 0
                    ? () => setStops((all) => all.toSpliced(i - 1, 2, stop, all[i - 1] ?? stop))
                    : null
                }
                onRemove={() => setStops((all) => all.filter(({ key }) => key !== stop.key))}
              />
            ))}
          </>
        )}
      </ChangeForm>

      <section className="map-column" aria-label={t.legs}>
        <LineMap
          tilesUrl={TILES_URL}
          year={from}
          before={before?.lines ?? null}
          lines={lines}
          readOnly={readOnly}
          directed
          onDraw={(line) => addLines([line])}
          onError={(problem) => {
            console.error(problem);
            setMapError(t.mapFailed);
          }}
        />
      </section>
    </div>
  );
}

/** The legs of each branch go in order, and all of them in the years of the route. */
function requireTrips(
  { from, to }: Years,
  trips: Parameters<typeof scheduleLegs>[1],
  calendar: Calendar,
) {
  const whole = (year: number) => ({ year, month: null, day: null });
  try {
    scheduleLegs({ first: whole(from), last: whole(to), approximate: false, calendar }, trips);
  } catch {
    throw new ApiError('LEG_DATES', 'Not in order');
  }
}
