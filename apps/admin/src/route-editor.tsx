import {
  operations,
  type RouteKind,
  type RouteQuery,
  type RouteSubtypesQuery,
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
import { ROUTE_CLASSES } from './route-subtypes.tsx';
import { PasteGeojson } from './shape-fields.tsx';
import { isOut, SomeYears, toSome, type Years } from './some-years.tsx';
import { formatPeriod, formatYear } from './years.ts';

const KINDS: RouteKind[] = [...ROUTE_CLASSES, 'RIVER'];

/** With a key because they come and go. Its years are nothing if it has all the ones of the route. */
interface Leg {
  key: number;
  line: Line;
  years: Years | null;
  details: LegDetails;
}
type LegDetails = Pick<Found['legs'][number], 'medium' | 'certainty' | 'direction' | 'importance'>;
const PLAIN: LegDetails = {
  ...{ medium: 'LAND', certainty: 'APPROXIMATE', direction: 'NONE', importance: 2 },
};
interface State {
  slug: string;
  name: string;
  years: Years | null;
}
type Found = Pick<NonNullable<RouteQuery['route']>, 'from' | 'to' | 'legs' | 'states'>;

let lastKey = 0;
/** The years of a part, if it does not have all of them. */
const partOf = (years: Years | null) => years && formatPeriod(years.from, years.to);
const newLeg = (line: Line, details: LegDetails, years: Years | null = null): Leg => ({
  ...{ key: ++lastKey, line, years, details },
});
const readLegs = (route: Found): Leg[] =>
  route.legs.map(({ line, from, to, medium, certainty, direction, importance }) =>
    newLeg(line, { medium, certainty, direction, importance }, toSome({ from, to }, route)),
  );
const readStates = (route: Found): State[] =>
  route.states.flatMap(({ slug, addedBy, name, ...years }) => {
    const own = slug ?? addedBy;
    // One that is no longer on the map cannot be saved again.
    return own ? [{ slug: own, name, years: toSome(years, route) }] : [];
  });
const toInput = (years: Years | null) => years ?? { from: null, to: null };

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
      setResource(route.resource ?? '');
      setFrom(route.from);
      setTo(route.to);
      setLegs(readLegs(route));
      setStates(readStates(route));
    });
  };
  /** They are like the last one, because most routes are the same all along. */
  const addLines = (added: Line[]) =>
    setLegs((all) => [...all, ...added.map((line) => newLeg(line, all.at(-1)?.details ?? PLAIN))]);
  const editLeg = (key: number, edited: Partial<LegDetails>) =>
    setLegs((all) =>
      all.map((one) =>
        one.key === key ? { ...one, details: { ...one.details, ...edited } } : one,
      ),
    );
  const chooseKind = (chosen: RouteKind) => {
    setKind(chosen);
    setSubtype('');
    setOtherKinds((all) => (chosen === 'RIVER' ? [] : all.filter((one) => one !== chosen)));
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
          if (!legs.length) throw new ApiError('NO_LEGS', 'No legs');
          if (!states.length && kind !== 'RIVER')
            throw new ApiError('NO_ROUTE_STATES', 'No states');
          if ([...legs, ...states].some(({ years }) => isOut(years, whole)))
            throw new ApiError('ROUTE_YEARS', 'Years out of the route');
          const input = {
            ...common,
            ...{ slug: slug || null, kind, name, englishName, description, resource, holds },
            ...{ subtype: subtype || null, otherKinds },
            legs: legs.map(({ line, years, details }) => ({
              ...{ line, ...details, ...toInput(years) },
            })),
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
            <LegFields
              details={leg.details}
              isRiver={kind === 'RIVER'}
              onEdit={(edited) => editLeg(leg.key, edited)}
            />
            {legs.length > 1 && (
              <button
                type="button"
                className="secondary"
                onClick={() =>
                  setLegs((all) => all.map((one) => ({ ...one, details: leg.details })))
                }
              >
                {t.sameForAllLegs}
              </button>
            )}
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

/** What a leg goes over, how much is known of it, where it goes and how thick it is. */
function LegFields({
  details,
  isRiver,
  onEdit,
}: {
  details: LegDetails;
  isRiver: boolean;
  onEdit: (edited: Partial<LegDetails>) => void;
}) {
  const choice = <Value extends string>(
    label: string,
    options: Record<Value, string>,
    value: Value,
    onChoose: (chosen: Value) => void,
    hint?: string,
  ) => (
    <label className="field">
      {label}
      <select value={value} onChange={({ target }) => onChoose(target.value as Value)}>
        {(Object.keys(options) as Value[]).map((one) => (
          <option key={one} value={one}>
            {options[one]}
          </option>
        ))}
      </select>
      {hint && <small>{hint}</small>}
    </label>
  );
  const { medium, certainty, direction, importance } = details;
  return (
    <>
      {!isRiver &&
        choice(t.legMedium, t.legMediums, medium, (chosen) => onEdit({ medium: chosen }))}
      {choice(t.legCertainty, t.legCertainties, certainty, (chosen) =>
        onEdit({ certainty: chosen }),
      )}
      {choice(
        t.legDirection,
        t.legDirections,
        direction,
        (chosen) => onEdit({ direction: chosen }),
        t.legDirectionHint,
      )}
      {choice(
        t.legImportance,
        t.legImportances,
        String(importance) as '1' | '2' | '3',
        (chosen) => onEdit({ importance: Number(chosen) }),
        t.legImportanceHint,
      )}
    </>
  );
}
