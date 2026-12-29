import type { RouteQuery } from '@histograph/contracts/panel';
import type { HistoricalDate } from '@histograph/domain';
import type { Line } from '@histograph/map/editor';
import { useId } from 'react';
import { DateField } from './date-field.tsx';
import { readDate } from './dating-fields.tsx';
import { Field, Fold } from './form.tsx';
import t from './i18n/es.json';
import { type OwnSource, OwnSourceFields, readOwnSource } from './own-source.tsx';
import { PointFields, type TypedPoint } from './point-fields.tsx';
import { SomeYears, toSome, type Years } from './some-years.tsx';
import { formatPeriod, formatYear } from './years.ts';

type Found = Pick<NonNullable<RouteQuery['route']>, 'from' | 'to' | 'legs' | 'states' | 'stops'>;

let lastKey = 0;
/** The parts have a key because they come and go. */
export const newKey = () => ++lastKey;

type Details = Pick<Found['legs'][number], 'medium' | 'certainty' | 'direction' | 'importance'>;
/** Its years are nothing if it has all the ones of the route. */
export interface Leg extends Details {
  key: number;
  line: Line;
  /** Nothing for the ones that are in none. */
  branch: string;
  stage: string;
  years: Years | null;
  /** Only in a journey, where they go instead of the years. */
  departed: HistoricalDate | null;
  arrived: HistoricalDate | null;
  source: OwnSource | null;
}
export const PLAIN = {
  ...{ medium: 'LAND', certainty: 'APPROXIMATE', direction: 'NONE', importance: 2 },
  ...{ branch: '', stage: '', years: null, departed: null, arrived: null, source: null },
} satisfies Omit<Leg, 'key' | 'line'>;
/** What the legs of a route have in common, unless someone says something else. */
export const alike = ({ medium, certainty, direction, importance, branch, stage }: Leg) => ({
  ...{ medium, certainty, direction, importance, branch, stage },
});

const readSome = (date: HistoricalDate | null) => date && readDate(date);
export const readLegs = (route: Found): Leg[] =>
  route.legs.map(({ line, medium, certainty, direction, importance, ...leg }) => ({
    ...{ key: newKey(), line, medium, certainty, direction, importance },
    ...{ branch: leg.branch ?? '', stage: leg.stage ?? '', years: toSome(leg, route) },
    ...{ departed: readSome(leg.departed), arrived: readSome(leg.arrived) },
    source: readOwnSource(leg.source),
  }));

/** The years of a part, if it does not have all of them. */
export const partOf = (years: Years | null) => years && formatPeriod(years.from, years.to);

export interface Participant {
  key: number;
  /** Nothing if it is only a name. */
  slug: string | null;
  name: string;
  role: Found['states'][number]['role'];
  years: Years | null;
}
export const readParticipants = (route: Found): Participant[] =>
  route.states.flatMap(({ slug, addedBy, isNamed, name, role, ...years }) => {
    const own = slug ?? addedBy;
    // A state that is no longer on the map cannot be saved again.
    return own || isNamed
      ? [{ key: newKey(), slug: own, name, role, years: toSome(years, route) }]
      : [];
  });

export interface Stop {
  key: number;
  role: Found['stops'][number]['role'];
  /** Of a city or a site. Nothing if it is only a name with a point. */
  slug: string | null;
  name: string;
  point: TypedPoint;
  date: HistoricalDate | null;
}
export const readStops = (route: Found): Stop[] =>
  route.stops.flatMap(({ slug, addedBy, isNamed, name, role, longitude, latitude, date }) => {
    const own = slug ?? addedBy;
    const point = { longitude: String(longitude ?? ''), latitude: String(latitude ?? '') };
    return own || isNamed
      ? [{ key: newKey(), role, slug: own, name, point, date: readSome(date) }]
      : [];
  });

interface ChoiceProps<Value extends string> {
  label: string;
  options: Record<Value, string>;
  value: Value;
  hint?: string;
  onChoose: (chosen: Value) => void;
}
function Choice<Value extends string>({
  label,
  options,
  value,
  hint,
  onChoose,
}: ChoiceProps<Value>) {
  return (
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
}

interface PartActions {
  /** What it is, for the buttons. */
  which: string;
  /** Nothing for the first one, or if the order means nothing. */
  onEarlier?: (() => void) | null;
  onRemove: () => void;
}
const PartButtons = ({ which, onEarlier, onRemove }: PartActions) => (
  <>
    {onEarlier && (
      <button type="button" className="secondary" onClick={onEarlier}>
        {`${t.earlier} ${which}`}
      </button>
    )}
    <button type="button" className="secondary" onClick={onRemove}>
      {`${t.remove} ${which}`}
    </button>
  </>
);

interface LegProps extends Omit<PartActions, 'which'> {
  /** From 1. */
  place: number;
  leg: Leg;
  whole: Years;
  isRiver: boolean;
  journey: boolean;
  /** The ones that other legs have, to write them alike. */
  branches: string[];
  stages: string[];
  onEdit: (edited: Partial<Leg>) => void;
  /** Nothing if there is only this one. */
  onCopy: (() => void) | null;
}
/** When a leg was, what it goes over, how much is known of it and how it is drawn. */
export function LegFields({ place, leg, whole, isRiver, journey, ...props }: LegProps) {
  const { branches, stages, onEdit, onCopy, onEarlier, onRemove } = props;
  const { key, line, branch, stage, years, medium, certainty, direction, importance } = leg;
  const which = `${t.leg.toLowerCase()} ${place}`;
  const id = useId();
  const start = leg.departed ?? { year: whole.from, month: null, day: null };
  const end = leg.arrived ?? start;
  const when = journey ? formatPeriod(start.year, end.year) : partOf(years);
  return (
    <Fold
      title={`${t.leg} ${place}`}
      summary={[branch, stage, when].filter(Boolean).join(', ') || null}
    >
      {journey ? (
        <>
          <DateField
            label={t.departed}
            value={start}
            onChange={(date) => onEdit({ departed: date, arrived: end })}
          />
          <DateField
            label={t.arrived}
            value={end}
            onChange={(date) => onEdit({ departed: start, arrived: date })}
          />
        </>
      ) : (
        <SomeYears
          label={t.routeAllYears}
          years={years}
          whole={whole}
          onYears={(chosen) => onEdit({ years: chosen })}
        />
      )}
      {!isRiver && (
        <Choice
          label={t.legMedium}
          options={t.legMediums}
          value={medium}
          onChoose={(chosen) => onEdit({ medium: chosen })}
        />
      )}
      <Choice
        label={t.legCertainty}
        options={t.legCertainties}
        value={certainty}
        onChoose={(chosen) => onEdit({ certainty: chosen })}
      />
      {/* A journey goes as each line is drawn. */}
      {!journey && (
        <Choice
          label={t.legDirection}
          options={t.legDirections}
          value={direction}
          hint={t.legDirectionHint}
          onChoose={(chosen) => onEdit({ direction: chosen })}
        />
      )}
      <Choice
        label={t.legImportance}
        options={t.legImportances}
        value={String(importance) as '1' | '2' | '3'}
        hint={t.legImportanceHint}
        onChoose={(chosen) => onEdit({ importance: Number(chosen) })}
      />
      <Field
        label={t.legBranch}
        name={`branch${key}`}
        hint={t.legBranchHint}
        list={`${id}-branches`}
        maxLength={200}
        required={false}
        value={branch}
        onChange={({ target }) => onEdit({ branch: target.value })}
      />
      <Field
        label={t.legStage}
        name={`stage${key}`}
        hint={t.legStageHint}
        list={`${id}-stages`}
        maxLength={200}
        required={false}
        value={stage}
        onChange={({ target }) => onEdit({ stage: target.value })}
      />
      <datalist id={`${id}-branches`}>
        {branches.map((one) => (
          <option key={one} value={one} />
        ))}
      </datalist>
      <datalist id={`${id}-stages`}>
        {stages.map((one) => (
          <option key={one} value={one} />
        ))}
      </datalist>
      <OwnSourceFields
        label={t.sameRouteSource}
        name={`leg${key}`}
        source={leg.source}
        onSource={(source) => onEdit({ source })}
      />
      {onCopy && (
        <button type="button" className="secondary" onClick={onCopy}>
          {t.sameForAllLegs}
        </button>
      )}
      {journey && (
        <button
          type="button"
          className="secondary"
          onClick={() => onEdit({ line: { ...line, coordinates: line.coordinates.toReversed() } })}
        >
          {`${t.reverse} ${which}`}
        </button>
      )}
      <PartButtons which={which} onEarlier={onEarlier ?? null} onRemove={onRemove} />
    </Fold>
  );
}

interface ParticipantProps extends Pick<PartActions, 'onRemove'> {
  participant: Participant;
  whole: Years;
  onEdit: (edited: Partial<Participant>) => void;
}
/** What a state, a person or a people had to do with the route, and when. */
export function ParticipantFields({ participant, whole, onEdit, onRemove }: ParticipantProps) {
  const { name, role, years } = participant;
  return (
    <Fold
      title={name}
      summary={[role && t.participantRoles[role], partOf(years)].filter(Boolean).join(', ') || null}
    >
      <Choice
        label={t.participantRole}
        options={{ '': t.unknownRole, ...t.participantRoles }}
        value={role ?? ''}
        onChoose={(chosen) => onEdit({ role: chosen || null })}
      />
      <SomeYears
        label={t.routeAllYears}
        years={years}
        whole={whole}
        onYears={(chosen) => onEdit({ years: chosen })}
      />
      <PartButtons which={name} onRemove={onRemove} />
    </Fold>
  );
}

interface StopProps extends Omit<PartActions, 'which'> {
  /** From 1. */
  place: number;
  stop: Stop;
  /** Where its legs start and end, to place it there. */
  legs: readonly Leg[];
  /** The first year of the route. */
  from: number;
  onEdit: (edited: Partial<Stop>) => void;
}
export function StopFields({ place, stop, legs, from, onEdit, onEarlier, onRemove }: StopProps) {
  const { key, role, slug, name, point, date } = stop;
  const title = `${t.stop} ${place}`;
  const ends = legs.flatMap(({ line }, i) => [
    { label: `${t.startOfLeg} ${i + 1}`, at: line.coordinates[0] },
    { label: `${t.endOfLeg} ${i + 1}`, at: line.coordinates.at(-1) },
  ]);
  return (
    <Fold
      title={title}
      open={!slug && !name}
      summary={[name, t.stopRoles[role].toLowerCase(), date && formatYear(date.year)]
        .filter(Boolean)
        .join(', ')}
    >
      {slug ? (
        <p>
          <strong>{name}</strong>, {t.placeOfMap}
        </p>
      ) : (
        <>
          <Field
            label={t.spanishName}
            name={`stop${key}`}
            maxLength={200}
            value={name}
            onChange={({ target }) => onEdit({ name: target.value })}
          />
          {ends.length > 0 && (
            <label className="field">
              {t.placeStop}
              <select
                value=""
                onChange={({ target }) => {
                  const [x, y] = ends[Number(target.value)]?.at ?? [];
                  onEdit({ point: { longitude: String(x), latitude: String(y) } });
                }}
              >
                <option value="">{t.chooseEnd}</option>
                {ends.map(({ label }, i) => (
                  <option key={label} value={i}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          )}
          <PointFields point={point} onPoint={(chosen) => onEdit({ point: chosen })} />
        </>
      )}
      <Choice
        label={t.stopRole}
        options={t.stopRoles}
        value={role}
        onChoose={(chosen) => onEdit({ role: chosen })}
      />
      <label className="choice">
        <input
          type="checkbox"
          checked={date !== null}
          onChange={({ target }) =>
            onEdit({ date: target.checked ? { year: from, month: null, day: null } : null })
          }
        />
        {t.knownStopDate}
      </label>
      {date && (
        <DateField
          label={t.stopDate}
          value={date}
          onChange={(chosen) => onEdit({ date: chosen })}
        />
      )}
      <PartButtons which={title.toLowerCase()} onEarlier={onEarlier ?? null} onRemove={onRemove} />
    </Fold>
  );
}
