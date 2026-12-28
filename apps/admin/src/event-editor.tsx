import {
  type EventKind,
  type EventQuery,
  type EventRole,
  type EventsQuery,
  operations,
} from '@histograph/contracts/panel';
import {
  type Calendar,
  type HistoricalDate,
  toPostgresDays,
  usualCalendar,
} from '@histograph/domain';
import { PlaceMap } from '@histograph/map/editor';
import { useEffect, useMemo, useState } from 'react';
import { ApiError, ask } from './api.ts';
import { ChangeForm, type ChangeOf, TILES_URL } from './change-form.tsx';
import { DateField } from './date-field.tsx';
import { type Entity, EntityPicker } from './entity-picker.tsx';
import { ErrorMessage, Field, useAction } from './form.tsx';
import t from './i18n/es.json';
import { PointFields, toPlace, usePoint } from './point-fields.tsx';
import { formatYear } from './years.ts';

const KINDS: EventKind[] = ['BATTLE', 'SIEGE', 'TREATY', 'OTHER'];
const ROLES: EventRole[] = ['ATTACKER', 'DEFENDER', 'SIGNATORY', 'MEDIATOR', 'OTHER'];
const CALENDARS = { julian: 'JULIAN', gregorian: 'GREGORIAN' } as const;

type Found = Pick<
  NonNullable<EventQuery['event']>,
  'first' | 'last' | 'calendar' | 'participants' | 'citySlug' | 'cityName'
>;
/** With a key because they come and go. */
interface Participant {
  key: number;
  role: EventRole;
  name: string;
  /** Its state or its region on the map. */
  slug: string | null;
  leaders: string;
  won: boolean;
}

let lastKey = 0;
const newParticipant = (role: EventRole): Participant => ({
  ...{ key: ++lastKey, role, name: '', slug: null, leaders: '', won: false },
});
const readParticipants = ({ participants }: Found): Participant[] =>
  participants.map(({ role, name, slug, leaders, won }) => ({
    ...{ key: ++lastKey, role, name, slug, leaders: leaders ?? '', won },
  }));
const readDate = ({ year, month, day }: HistoricalDate): HistoricalDate => ({ year, month, day });
/** Nothing if it was over at once. */
const readLast = ({ first, last }: Found): HistoricalDate | null =>
  JSON.stringify(readDate(first)) === JSON.stringify(readDate(last)) ? null : readDate(last);
const readCalendar = ({ calendar }: Found): Calendar =>
  calendar === 'JULIAN' ? 'julian' : 'gregorian';
const readCity = ({ citySlug, cityName }: Found): Entity | null =>
  citySlug ? { slug: citySlug, name: cityName ?? citySlug } : null;

/** A battle, a siege, a treaty or something else: a date, a point, and who took part. */
export function EventEditor({ change }: { change: ChangeOf<'EventChange'> | null }) {
  const readOnly = change !== null && !change.editable;
  const [events, setEvents] = useState<EventsQuery['events']>([]);
  /** Nothing for a new one. */
  const [slug, setSlug] = useState(change?.slug ?? '');
  const [kind, setKind] = useState<EventKind>(change?.eventKind ?? 'BATTLE');
  const [name, setName] = useState(change?.eventName ?? '');
  const [englishName, setEnglishName] = useState(change?.eventEnglishName ?? '');
  const [holds, setHolds] = useState(change?.holds ?? true);
  const [first, setFirst] = useState<HistoricalDate>(
    change ? readDate(change.first) : { year: 1, month: null, day: null },
  );
  const [last, setLast] = useState(() => (change ? readLast(change) : null));
  const [approximate, setApproximate] = useState(change?.approximate ?? false);
  /** Nothing for the one that sources use at that time. */
  const [chosenCalendar, setCalendar] = useState(() => (change ? readCalendar(change) : null));
  const { point, setPoint, placeAt } = usePoint(change);
  const [city, setCity] = useState(() => (change ? readCity(change) : null));
  const [participants, setParticipants] = useState<Participant[]>(() =>
    change ? readParticipants(change) : [newParticipant('ATTACKER'), newParticipant('DEFENDER')],
  );
  const [result, setResult] = useState(change?.result ?? '');
  const [mapError, setMapError] = useState('');
  const { error, run } = useAction();
  const calendar = chosenCalendar ?? usualCalendar(first);
  const drawn = useMemo(
    () => ({ first, last, city, participants, point }),
    [first, last, city, participants, point],
  );
  // Only when the page opens.
  useEffect(() => {
    run(async () => setEvents((await ask(operations.Events, {})).events));
  }, []);

  /** It starts from what the map has, so that only what is wrong has to change. */
  const choose = (chosen: string) => {
    setSlug(chosen);
    if (!chosen) return setHolds(true);
    run(async () => {
      const { event } = await ask(operations.Event, { slug: chosen });
      if (!event) return;
      setKind(event.kind);
      setName(event.name);
      setEnglishName(event.englishName ?? '');
      setFirst(readDate(event.first));
      setLast(readLast(event));
      setApproximate(event.approximate);
      setCalendar(readCalendar(event));
      placeAt([event.longitude, event.latitude]);
      setCity(readCity(event));
      setParticipants(readParticipants(event));
      setResult(event.result ?? '');
    });
  };
  const chooseCity = (chosen: Entity) => {
    setCity(chosen);
    if (toPlace(point)) return;
    // Most of them were in the city itself, or close to it.
    run(async () => {
      const { entity } = await ask(operations.City, { slug: chosen.slug });
      if (entity?.city) placeAt([entity.city.longitude, entity.city.latitude]);
    });
  };
  const edit = (key: number, changed: Partial<Participant>) =>
    setParticipants((all) => all.map((one) => (one.key === key ? { ...one, ...changed } : one)));

  return (
    <div className="editor">
      <ChangeForm
        change={change}
        label={t.newChanges.suceso}
        from={first.year}
        to={(last ?? first).year}
        drawn={drawn}
        onSave={async (id, { source, note }) => {
          try {
            toPostgresDays({ first, last: last ?? first, approximate, calendar });
          } catch {
            throw new ApiError('WRONG_DATE', 'Not a date');
          }
          const input = {
            ...{ source, note, slug: slug || null, kind, name, englishName, holds },
            ...{ first, last, approximate, calendar: CALENDARS[calendar] },
            ...{ longitude: Number(point.longitude), latitude: Number(point.latitude) },
            ...{ city: city?.slug ?? null, result },
            participants: participants.map(({ key, ...participant }) => participant),
          };
          return (await ask(operations.SaveEventChange, { id, change: input })).saveEventChange.id;
        }}
      >
        <ErrorMessage>{error || mapError}</ErrorMessage>
        <fieldset>
          <legend>{t.event}</legend>
          <label className="field">
            {t.whichEvent}
            <select value={slug} onChange={({ target }) => choose(target.value)}>
              <option value="">{t.newEvent}</option>
              {/* The one of an old change may no longer be on the map. */}
              {change?.slug && !events.some((one) => one.slug === change.slug) && (
                <option value={change.slug}>{change.name}</option>
              )}
              {events.map((one) => (
                <option key={one.slug} value={one.slug}>
                  {`${one.name} (${t.eventKinds[one.kind].toLowerCase()}, ${formatYear(one.first.year)})`}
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
                {value ? t.eventStays : t.eventGoes}
              </label>
            ))}
          <label className="field">
            {t.eventKind}
            <select value={kind} onChange={({ target }) => setKind(target.value as EventKind)}>
              {KINDS.map((value) => (
                <option key={value} value={value}>
                  {t.eventKinds[value]}
                </option>
              ))}
            </select>
          </label>
          <Field
            label={t.spanishName}
            name="eventName"
            maxLength={200}
            value={name}
            onChange={({ target }) => setName(target.value)}
          />
          <Field
            label={t.optionalEnglishName}
            name="eventEnglishName"
            maxLength={200}
            required={false}
            value={englishName}
            onChange={({ target }) => setEnglishName(target.value)}
          />
        </fieldset>
        <DateField label={last ? t.firstDate : t.date} value={first} onChange={setFirst} />
        {last && <DateField label={t.lastDate} value={last} onChange={setLast} />}
        <fieldset>
          <legend>{t.aboutDate}</legend>
          <label className="choice">
            <input
              type="checkbox"
              checked={last !== null}
              onChange={({ target }) => setLast(target.checked ? first : null)}
            />
            {t.lasted}
          </label>
          <label className="choice">
            <input
              type="checkbox"
              checked={approximate}
              onChange={({ target }) => setApproximate(target.checked)}
            />
            {t.approximateDate}
          </label>
          {/* A whole year is the same one in both. */}
          {(first.month !== null || (last && last.month !== null)) && (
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
        </fieldset>
        <fieldset>
          <legend>{t.place}</legend>
          <EntityPicker
            kinds={['CITY']}
            label={t.eventCity}
            hint={t.eventCityHint}
            entity={city}
            onChoose={chooseCity}
          />
          {city && (
            <button type="button" className="secondary" onClick={() => setCity(null)}>
              {t.withoutCity}
            </button>
          )}
          <small>{t.placeHint}</small>
          <PointFields point={point} onPoint={setPoint} />
        </fieldset>
        {participants.map((participant, i) => (
          <ParticipantFields
            key={participant.key}
            title={`${t.participant} ${i + 1}`}
            participant={participant}
            onEdit={(changed) => edit(participant.key, changed)}
            onRemove={() =>
              setParticipants((all) => all.filter(({ key }) => key !== participant.key))
            }
          />
        ))}
        <button
          type="button"
          className="secondary"
          onClick={() =>
            setParticipants((all) => [
              ...all,
              newParticipant(kind === 'TREATY' ? 'SIGNATORY' : 'OTHER'),
            ])
          }
        >
          {t.addParticipant}
        </button>
        <fieldset>
          <legend>{t.result}</legend>
          <Field
            label={t.howItEnded}
            name="result"
            hint={t.howItEndedHint}
            maxLength={500}
            required={false}
            value={result}
            onChange={({ target }) => setResult(target.value)}
          />
        </fieldset>
      </ChangeForm>

      <section className="map-column" aria-label={t.place}>
        <PlaceMap
          tilesUrl={TILES_URL}
          year={first.year}
          place={toPlace(point)}
          tool={readOnly ? 'choose' : 'place'}
          onChoose={() => {}}
          onPlace={placeAt}
          onError={(problem) => {
            console.error(problem);
            setMapError(t.mapFailed);
          }}
        />
      </section>
    </div>
  );
}

interface ParticipantFieldsProps {
  title: string;
  participant: Participant;
  onEdit: (changed: Partial<Participant>) => void;
  onRemove: () => void;
}
function ParticipantFields({ title, participant, onEdit, onRemove }: ParticipantFieldsProps) {
  const { key, role, name, slug, leaders, won } = participant;
  return (
    <fieldset>
      <legend>{title}</legend>
      <label className="field">
        {t.eventRole}
        <select value={role} onChange={({ target }) => onEdit({ role: target.value as EventRole })}>
          {ROLES.map((value) => (
            <option key={value} value={value}>
              {t.eventRoles[value]}
            </option>
          ))}
        </select>
      </label>
      <Field
        label={t.name}
        name={`participant${key}`}
        maxLength={200}
        value={name}
        onChange={({ target }) => onEdit({ name: target.value })}
      />
      <EntityPicker
        kinds={['POLITY', 'REGION']}
        label={t.participantState}
        hint={t.partyStateHint}
        entity={slug ? { slug, name: name || slug } : null}
        onChoose={(state) => onEdit({ slug: state.slug, name: name || state.name })}
      />
      {slug && (
        <button type="button" className="secondary" onClick={() => onEdit({ slug: null })}>
          {t.participantWithoutState}
        </button>
      )}
      <Field
        label={t.leaders}
        name={`leaders${key}`}
        maxLength={300}
        required={false}
        value={leaders}
        onChange={({ target }) => onEdit({ leaders: target.value })}
      />
      <label className="choice">
        <input
          type="checkbox"
          checked={won}
          onChange={({ target }) => onEdit({ won: target.checked })}
        />
        {t.participantWon}
      </label>
      <button type="button" className="secondary" onClick={onRemove}>
        {`${t.remove} ${title.toLowerCase()}`}
      </button>
    </fieldset>
  );
}
