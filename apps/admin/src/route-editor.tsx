import {
  operations,
  type RouteKind,
  type RouteQuery,
  type RoutesQuery,
} from '@histograph/contracts/panel';
import { type Line, LineMap, readLines } from '@histograph/map/editor';
import { useEffect, useMemo, useState } from 'react';
import { ApiError, ask } from './api.ts';
import { useBefore } from './before.ts';
import type { ChangeOf } from './change.ts';
import { ChangeForm, DescriptionField, TILES_URL, YearsFields } from './change-form.tsx';
import { EntityPicker } from './entity-picker.tsx';
import { ErrorMessage, Field, Fold, useAction } from './form.tsx';
import t from './i18n/es.json';
import { PasteGeojson } from './shape-fields.tsx';
import { isOut, SomeYears, toSome, type Years } from './some-years.tsx';
import { formatPeriod, formatYear } from './years.ts';

const KINDS: RouteKind[] = ['ROAD', 'RIVER', 'TRADE'];

/** With a key because they come and go. Its years are nothing if it has all the ones of the route. */
interface Leg {
  key: number;
  line: Line;
  years: Years | null;
}
interface State {
  slug: string;
  name: string;
  years: Years | null;
}
type Found = Pick<NonNullable<RouteQuery['route']>, 'from' | 'to' | 'legs' | 'states'>;

let lastKey = 0;
/** The years of a part, if it does not have all of them. */
const partOf = (years: Years | null) => years && formatPeriod(years.from, years.to);
const newLeg = (line: Line, years: Years | null = null): Leg => ({ key: ++lastKey, line, years });
const readLegs = (route: Found): Leg[] =>
  route.legs.map(({ line, ...years }) => newLeg(line, toSome(years, route)));
const readStates = (route: Found): State[] =>
  route.states.flatMap(({ slug, addedBy, name, ...years }) => {
    const own = slug ?? addedBy;
    // One that is no longer on the map cannot be saved again.
    return own ? [{ slug: own, name, years: toSome(years, route) }] : [];
  });
const toInput = (years: Years | null) => years ?? { from: null, to: null };

/** A road, a river or a trade route: one or several lines with their years, and its states. */
export function RouteEditor({ change }: { change: ChangeOf<'RouteChange'> | null }) {
  const readOnly = change !== null && !change.editable;
  const before = useBefore();
  const [routes, setRoutes] = useState<RoutesQuery['routes']>([]);
  /** Nothing for a new one. */
  const [slug, setSlug] = useState(change?.slug ?? '');
  const [kind, setKind] = useState<RouteKind>(change?.routeKind ?? 'ROAD');
  const [name, setName] = useState(change?.routeName ?? '');
  const [englishName, setEnglishName] = useState(change?.routeEnglishName ?? '');
  const [description, setDescription] = useState(change?.routeDescription ?? '');
  const [resource, setResource] = useState(change?.resource ?? '');
  const [holds, setHolds] = useState(change?.holds ?? true);
  const [from, setFrom] = useState(change?.from ?? 1);
  const [to, setTo] = useState(change?.to ?? 100);
  const [legs, setLegs] = useState<Leg[]>(() => (change ? readLegs(change) : []));
  const [states, setStates] = useState<State[]>(() => (change ? readStates(change) : []));
  const [mapError, setMapError] = useState('');
  const { error, run } = useAction();
  const lines = useMemo(() => legs.map(({ line }) => line), [legs]);
  const drawn = useMemo(() => ({ legs, states }), [legs, states]);
  const whole = { from, to };
  // Only when the page opens.
  useEffect(() => {
    run(async () => setRoutes((await ask(operations.Routes, {})).routes));
  }, []);

  /** It starts from what the map has, so that only what is wrong has to change. */
  const choose = (chosen: string) => {
    setSlug(chosen);
    if (!chosen) return setHolds(true);
    run(async () => {
      const { route } = await ask(operations.Route, { slug: chosen });
      if (!route) return;
      setKind(route.kind);
      setName(route.name);
      setEnglishName(route.englishName ?? '');
      setDescription(route.description ?? '');
      setResource(route.resource ?? '');
      setFrom(route.from);
      setTo(route.to);
      setLegs(readLegs(route));
      setStates(readStates(route));
    });
  };
  const addLines = (added: Line[]) =>
    setLegs((all) => [...all, ...added.map((line) => newLeg(line))]);

  return (
    <div className="editor">
      <ChangeForm
        change={change}
        label={t.newChanges.ruta}
        from={from}
        to={to}
        drawn={drawn}
        onSave={async (id, common) => {
          if (!legs.length) throw new ApiError('NO_LEGS', 'No legs');
          if (!states.length && kind !== 'RIVER')
            throw new ApiError('NO_ROUTE_STATES', 'No states');
          if ([...legs, ...states].some(({ years }) => isOut(years, whole)))
            throw new ApiError('ROUTE_YEARS', 'Years out of the route');
          const input = {
            ...common,
            ...{ slug: slug || null, kind, name, englishName, description, resource, holds },
            legs: legs.map(({ line, years }) => ({ line, ...toInput(years) })),
            states: states.map(({ slug, years }) => ({ slug, ...toInput(years) })),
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
            <select value={kind} onChange={({ target }) => setKind(target.value as RouteKind)}>
              {KINDS.map((value) => (
                <option key={value} value={value}>
                  {t.routeKinds[value]}
                </option>
              ))}
            </select>
          </label>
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
          <Field
            label={t.optionalResource}
            name="resource"
            maxLength={300}
            required={false}
            value={resource}
            onChange={({ target }) => setResource(target.value)}
          />
          <DescriptionField
            value={description}
            onChange={({ target }) => setDescription(target.value)}
          />
        </fieldset>
        <YearsFields from={from} to={to} onFrom={setFrom} onTo={setTo} />
        <fieldset>
          <legend>{t.routeStates}</legend>
          <EntityPicker
            kinds={['POLITY']}
            label={t.addRouteState}
            hint={t.routeStatesHint}
            entity={null}
            onChoose={({ slug, name }) =>
              setStates((all) =>
                all.some((one) => one.slug === slug) ? all : [...all, { slug, name, years: null }],
              )
            }
          />
        </fieldset>
        {states.map((state) => (
          <Fold key={state.slug} title={state.name} summary={partOf(state.years)}>
            <SomeYears
              label={t.routeAllYears}
              years={state.years}
              whole={whole}
              onYears={(years) =>
                setStates((all) =>
                  all.map((one) => (one.slug === state.slug ? { ...one, years } : one)),
                )
              }
            />
            <button
              type="button"
              className="secondary"
              onClick={() => setStates((all) => all.filter(({ slug }) => slug !== state.slug))}
            >
              {t.remove} {state.name}
            </button>
          </Fold>
        ))}
        <fieldset>
          <legend>{t.legs}</legend>
          <small>{t.legsHint}</small>
          <p role="status">{legs.length ? `${t.legsDrawn} ${legs.length}.` : t.noLegs}</p>
          <PasteGeojson read={readLines} onPaste={addLines} wrong={t.wrongLines} />
        </fieldset>
        {legs.map((leg, i) => (
          <Fold key={leg.key} title={`${t.leg} ${i + 1}`} summary={partOf(leg.years)}>
            <SomeYears
              label={t.routeAllYears}
              years={leg.years}
              whole={whole}
              onYears={(years) =>
                setLegs((all) => all.map((one) => (one.key === leg.key ? { ...one, years } : one)))
              }
            />
            <button
              type="button"
              className="secondary"
              onClick={() => setLegs((all) => all.filter(({ key }) => key !== leg.key))}
            >
              {`${t.remove} ${t.leg.toLowerCase()} ${i + 1}`}
            </button>
          </Fold>
        ))}
      </ChangeForm>

      <section className="map-column" aria-label={t.legs}>
        <LineMap
          tilesUrl={TILES_URL}
          year={from}
          before={before?.lines ?? null}
          lines={lines}
          readOnly={readOnly}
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
