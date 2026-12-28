import {
  type BattleForm,
  type EventKind,
  type EventQuery,
  type EventRole,
  type EventsQuery,
  operations,
} from '@histograph/contracts/panel';
import { PlaceMap } from '@histograph/map/editor';
import { useEffect, useMemo, useState } from 'react';
import { ask } from './api.ts';
import { useBefore } from './before.ts';
import type { ChangeOf } from './change.ts';
import { ChangeForm, TILES_URL } from './change-form.tsx';
import { DatingFields, useDating } from './dating-fields.tsx';
import { type Entity, EntityPicker } from './entity-picker.tsx';
import { ErrorMessage, Field, Fold, useAction } from './form.tsx';
import t from './i18n/es.json';
import { PointFields, toPlace, usePoint } from './point-fields.tsx';
import { useWars, WarDates, WarPicker } from './war-picker.tsx';
import { formatYear } from './years.ts';

const KINDS: EventKind[] = ['BATTLE', 'SIEGE', 'TREATY', 'OTHER'];
const FORMS: BattleForm[] = ['LAND', 'NAVAL', 'AIR', 'BOMBARDMENT'];
const ROLES: EventRole[] = ['ATTACKER', 'DEFENDER', 'SIGNATORY', 'MEDIATOR', 'OTHER'];

type Found = Pick<
  NonNullable<EventQuery['event']>,
  | 'participants'
  | 'citySlug'
  | 'cityName'
  | 'ofWarSlug'
  | 'ofWarName'
  | 'ofSiegeSlug'
  | 'ofSiegeName'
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
const readCity = ({ citySlug, cityName }: Found): Entity | null =>
  citySlug ? { slug: citySlug, name: cityName ?? citySlug } : null;
const readWar = ({ ofWarSlug, ofWarName }: Found): Entity | null =>
  ofWarSlug ? { slug: ofWarSlug, name: ofWarName ?? ofWarSlug } : null;
const readSiege = ({ ofSiegeSlug, ofSiegeName }: Found): Entity | null =>
  ofSiegeSlug ? { slug: ofSiegeSlug, name: ofSiegeName ?? ofSiegeSlug } : null;

/** A battle, a siege, a treaty or something else: a date, a point, and who took part. */
export function EventEditor({ change }: { change: ChangeOf<'EventChange'> | null }) {
  const readOnly = change !== null && !change.editable;
  const before = useBefore();
  const [events, setEvents] = useState<EventsQuery['events']>([]);
  /** Nothing for a new one. */
  const [slug, setSlug] = useState(change?.slug ?? '');
  const [kind, setKind] = useState<EventKind>(change?.eventKind ?? 'BATTLE');
  /** Only for a battle. */
  const [forms, setForms] = useState<BattleForm[]>(change?.forms ?? []);
  const [name, setName] = useState(change?.eventName ?? '');
  const [englishName, setEnglishName] = useState(change?.eventEnglishName ?? '');
  const [holds, setHolds] = useState(change?.holds ?? true);
  const when = useDating(change, { first: { year: 1, month: null, day: null }, last: null });
  const [war, setWar] = useState(() => (change ? readWar(change) : null));
  /** Only for a battle. */
  const [siege, setSiege] = useState(() => (change ? readSiege(change) : null));
  const { wars, error: listError } = useWars();
  const { point, setPoint, placeAt } = usePoint(change);
  const [city, setCity] = useState(() => (change ? readCity(change) : null));
  const [participants, setParticipants] = useState<Participant[]>(() =>
    change ? readParticipants(change) : [newParticipant('ATTACKER'), newParticipant('DEFENDER')],
  );
  const [result, setResult] = useState(change?.result ?? '');
  const [mapError, setMapError] = useState('');
  const { error, run } = useAction();
  const sieges = events.filter((one) => one.kind === 'SIEGE' && one.slug !== slug);
  const drawn = useMemo(
    () => ({ when, city, participants, point }),
    [when, city, participants, point],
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
      setForms(event.forms);
      setName(event.name);
      setEnglishName(event.englishName ?? '');
      when.read(event);
      setWar(readWar(event));
      setSiege(readSiege(event));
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
        from={when.from}
        to={when.to}
        drawn={drawn}
        onSave={async (id, { source, note }) => {
          const input = {
            ...{ source, note, slug: slug || null, kind, name, englishName, holds },
            ...(kind === 'BATTLE'
              ? { forms, siege: siege?.slug ?? null }
              : { forms: [], siege: null }),
            ...{ ...when.toInput(), war: war?.slug ?? null },
            ...{ longitude: Number(point.longitude), latitude: Number(point.latitude) },
            ...{ city: city?.slug ?? null, result },
            participants: participants.map(({ key, ...participant }) => participant),
          };
          return (await ask(operations.SaveEventChange, { id, change: input })).saveEventChange.id;
        }}
      >
        <ErrorMessage>{error || listError || mapError}</ErrorMessage>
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
          {kind === 'BATTLE' && (
            <div className="choices">
              {FORMS.map((form) => (
                <label key={form} className="choice">
                  <input
                    type="checkbox"
                    checked={forms.includes(form)}
                    onChange={({ target }) =>
                      setForms((all) =>
                        FORMS.filter((one) => (one === form ? target.checked : all.includes(one))),
                      )
                    }
                  />
                  {t.battleForms[form]}
                </label>
              ))}
            </div>
          )}
          {kind === 'BATTLE' && <small>{t.battleFormsHint}</small>}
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
        <DatingFields value={when} />
        <Fold title={t.war} summary={[war?.name, siege?.name].filter(Boolean).join(', ')}>
          <WarPicker label={t.ofWar} none={t.noWar} wars={wars} war={war} onChoose={setWar} />
          {kind === 'BATTLE' && (
            <label className="field">
              {t.ofSiege}
              <select
                value={siege?.slug ?? ''}
                onChange={({ target }) =>
                  setSiege(sieges.find((one) => one.slug === target.value) ?? null)
                }
              >
                <option value="">{t.noSiege}</option>
                {/* The one of an old change may no longer be on the map. */}
                {siege && !sieges.some((one) => one.slug === siege.slug) && (
                  <option value={siege.slug}>{siege.name}</option>
                )}
                {sieges.map((one) => (
                  <option key={one.slug} value={one.slug}>
                    {`${one.name} (${formatYear(one.first.year)})`}
                  </option>
                ))}
              </select>
              <small>{t.ofSiegeHint}</small>
            </label>
          )}
        </Fold>
        <WarDates wars={wars} war={war} from={when.from} to={when.to} />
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
        <Fold title={t.result} summary={result}>
          <Field
            label={t.howItEnded}
            name="result"
            hint={t.howItEndedHint}
            maxLength={500}
            required={false}
            value={result}
            onChange={({ target }) => setResult(target.value)}
          />
        </Fold>
      </ChangeForm>

      <section className="map-column" aria-label={t.place}>
        <PlaceMap
          tilesUrl={TILES_URL}
          year={when.from}
          before={before?.place ?? null}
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
    <Fold
      title={title}
      summary={name && `${name}, ${t.eventRoles[role].toLowerCase()}`}
      open={!name}
    >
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
    </Fold>
  );
}
