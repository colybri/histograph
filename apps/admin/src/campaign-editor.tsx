import {
  type CampaignQuery,
  type CampaignsQuery,
  type EventsQuery,
  operations,
  type WarQuery,
} from '@histograph/contracts/panel';
import { type HistoricalDate, scheduleMovements } from '@histograph/domain';
import { type Line, LineMap, readLines } from '@histograph/map/editor';
import { useEffect, useMemo, useState } from 'react';
import { ApiError, ask } from './api.ts';
import { useBefore } from './before.ts';
import type { ChangeOf } from './change.ts';
import { ChangeForm, TILES_URL } from './change-form.tsx';
import { DateField } from './date-field.tsx';
import { DatingFields, readDate, useDating } from './dating-fields.tsx';
import type { Entity } from './entity-picker.tsx';
import { ErrorMessage, Field, Fold, useAction } from './form.tsx';
import t from './i18n/es.json';
import { PasteGeojson } from './shape-fields.tsx';
import { useWars, WarDates, WarPicker } from './war-picker.tsx';
import { formatPeriod, formatYear } from './years.ts';

interface Source {
  title: string;
  url: string;
  locator: string;
}
/** With a key because they come and go. */
interface Movement {
  key: number;
  name: string;
  line: Line;
  departed: HistoricalDate;
  arrived: HistoricalDate;
  /** Nothing if it is the one of the campaign. */
  source: Source | null;
}
type Found = Pick<
  NonNullable<CampaignQuery['campaign']>,
  'ofWarSlug' | 'ofWarName' | 'sideId' | 'sideName' | 'movements' | 'events'
>;
type Side = Pick<NonNullable<WarQuery['war']>['sides'][number], 'id' | 'name'>;
type Event = Pick<EventsQuery['events'][number], 'slug' | 'name'> & { first: { year: number } };

let lastKey = 0;
const readMovements = ({ movements }: Found): Movement[] =>
  movements.map(({ name, line, departed, arrived, source }) => ({
    ...{ key: ++lastKey, name: name ?? '', line },
    ...{ departed: readDate(departed), arrived: readDate(arrived) },
    source: source && { title: source.title, url: source.url ?? '', locator: source.locator },
  }));
const readWar = ({ ofWarSlug, ofWarName }: Found): Entity | null =>
  ofWarSlug ? { slug: ofWarSlug, name: ofWarName ?? ofWarSlug } : null;
const readSide = ({ sideId, sideName }: Found): Side | null =>
  sideId ? { id: sideId, name: sideName } : null;

/** The way of an army of one side: its movements on the map, one after the other, and its battles. */
export function CampaignEditor({ change }: { change: ChangeOf<'CampaignChange'> | null }) {
  const readOnly = change !== null && !change.editable;
  const before = useBefore();
  const [campaigns, setCampaigns] = useState<CampaignsQuery['campaigns']>([]);
  const [allEvents, setAllEvents] = useState<Event[]>([]);
  /** Nothing for a new one. */
  const [slug, setSlug] = useState(change?.slug ?? '');
  const [name, setName] = useState(change?.campaignName ?? '');
  const [englishName, setEnglishName] = useState(change?.campaignEnglishName ?? '');
  const [holds, setHolds] = useState(change?.holds ?? true);
  const when = useDating(change, {
    first: { year: 1, month: null, day: null },
    last: { year: 2, month: null, day: null },
  });
  const { wars, error: listError } = useWars();
  const [war, setWar] = useState(() => (change ? readWar(change) : null));
  const [sides, setSides] = useState<Side[]>([]);
  const [side, setSide] = useState(() => (change ? readSide(change) : null));
  /** Only without a war. */
  const [army, setArmy] = useState(change && !change.sideId ? change.sideName : '');
  const [leaders, setLeaders] = useState(change?.leaders ?? '');
  const [movements, setMovements] = useState<Movement[]>(() =>
    change ? readMovements(change) : [],
  );
  const [events, setEvents] = useState<Event[]>(change?.events ?? []);
  const [result, setResult] = useState(change?.result ?? '');
  const [mapError, setMapError] = useState('');
  const { error, run } = useAction();
  const lines = useMemo(() => movements.map(({ line }) => line), [movements]);
  const drawn = useMemo(() => ({ when, movements, events }), [when, movements, events]);
  // Only when the page opens.
  useEffect(() => {
    run(async () => {
      const [mine, others] = await Promise.all([
        ask(operations.Campaigns, {}),
        ask(operations.Events, {}),
      ]);
      setCampaigns(mine.campaigns);
      setAllEvents(others.events);
    });
  }, []);
  const warSlug = war?.slug;
  useEffect(() => {
    setSides([]);
    if (warSlug)
      run(async () => setSides((await ask(operations.War, { slug: warSlug })).war?.sides ?? []));
  }, [warSlug]);

  /** It starts from what the map has, so that only what is wrong has to change. */
  const choose = (chosen: string) => {
    setSlug(chosen);
    if (!chosen) return setHolds(true);
    run(async () => {
      const { campaign } = await ask(operations.Campaign, { slug: chosen });
      if (!campaign) return;
      setName(campaign.name);
      setEnglishName(campaign.englishName ?? '');
      when.read(campaign);
      setWar(readWar(campaign));
      setSide(readSide(campaign));
      setArmy(campaign.sideId ? '' : campaign.sideName);
      setLeaders(campaign.leaders ?? '');
      setMovements(readMovements(campaign));
      setEvents(campaign.events);
      setResult(campaign.result ?? '');
    });
  };
  /** Each one leaves when the one before arrives, until someone says something else. */
  const addLines = (added: Line[]) =>
    setMovements((all) => {
      const start = all.at(-1)?.arrived ?? when.dating.first;
      return [
        ...all,
        ...added.map((line) => ({
          ...{ key: ++lastKey, name: '', line, departed: start, arrived: start, source: null },
        })),
      ];
    });
  const edit = (key: number, changed: Partial<Movement>) =>
    setMovements((all) => all.map((one) => (one.key === key ? { ...one, ...changed } : one)));
  const outside = events.filter(({ first }) => first.year < when.from || first.year > when.to);

  return (
    <div className="editor">
      <ChangeForm
        change={change}
        label={t.newChanges.campana}
        from={when.from}
        to={when.to}
        drawn={drawn}
        onSave={async (id, { source, note }) => {
          const dates = when.toInput();
          if (!movements.length) throw new ApiError('NO_MOVEMENTS', 'No movements');
          if (war && !side) throw new ApiError('NO_SIDE', 'No side');
          try {
            scheduleMovements(when.dating, movements);
          } catch {
            throw new ApiError('MOVEMENT_DATES', 'Not in order');
          }
          const input = {
            ...{ source, note, slug: slug || null, name, englishName, holds, ...dates },
            ...{ war: war?.slug ?? null, side: war ? side?.id : null, army: war ? null : army },
            ...{ leaders, result, events: events.map((event) => event.slug) },
            movements: movements.map(({ key, ...movement }) => movement),
          };
          return (await ask(operations.SaveCampaignChange, { id, change: input }))
            .saveCampaignChange.id;
        }}
      >
        <ErrorMessage>{error || listError || mapError}</ErrorMessage>
        <fieldset>
          <legend>{t.campaign}</legend>
          <label className="field">
            {t.whichCampaign}
            <select value={slug} onChange={({ target }) => choose(target.value)}>
              <option value="">{t.newCampaign}</option>
              {/* The one of an old change may no longer be on the map. */}
              {change?.slug && !campaigns.some((one) => one.slug === change.slug) && (
                <option value={change.slug}>{change.name}</option>
              )}
              {campaigns.map((one) => (
                <option key={one.slug} value={one.slug}>
                  {`${one.name} (${formatYear(one.first.year)} – ${formatYear(one.last.year)})`}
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
                {value ? t.campaignStays : t.campaignGoes}
              </label>
            ))}
          <Field
            label={t.spanishName}
            name="campaignName"
            maxLength={200}
            value={name}
            onChange={({ target }) => setName(target.value)}
          />
          <Field
            label={t.optionalEnglishName}
            name="campaignEnglishName"
            maxLength={200}
            required={false}
            value={englishName}
            onChange={({ target }) => setEnglishName(target.value)}
          />
        </fieldset>
        <DatingFields value={when} />
        <fieldset>
          <legend>{t.side}</legend>
          <WarPicker
            label={t.ofWar}
            none={t.noWar}
            wars={wars}
            war={war}
            onChoose={(chosen) => {
              setWar(chosen);
              setSide(null);
            }}
          />
          <WarDates wars={wars} war={war} from={when.from} to={when.to} />
          {war ? (
            <label className="field">
              {t.campaignSide}
              <select
                required
                value={side?.id ?? ''}
                onChange={({ target }) =>
                  setSide(sides.find(({ id }) => id === target.value) ?? null)
                }
              >
                <option value="">{t.chooseSide}</option>
                {/* Until they arrive, and if the war no longer has it. */}
                {side && !sides.some(({ id }) => id === side.id) && (
                  <option value={side.id}>{side.name}</option>
                )}
                {sides.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
              <small>{t.campaignSideHint}</small>
            </label>
          ) : (
            <Field
              label={t.army}
              name="army"
              hint={t.armyHint}
              maxLength={200}
              value={army}
              onChange={({ target }) => setArmy(target.value)}
            />
          )}
          <Field
            label={t.leaders}
            name="leaders"
            maxLength={300}
            required={false}
            value={leaders}
            onChange={({ target }) => setLeaders(target.value)}
          />
        </fieldset>
        <fieldset>
          <legend>{t.movements}</legend>
          <small>{t.movementsHint}</small>
          <p role="status">
            {movements.length ? `${t.movementsDrawn} ${movements.length}.` : t.noMovements}
          </p>
          <PasteGeojson read={readLines} onPaste={addLines} wrong={t.wrongLines} />
        </fieldset>
        {movements.map((movement, i) => (
          <MovementFields
            key={movement.key}
            title={`${t.movement} ${i + 1}`}
            movement={movement}
            onEdit={(changed) => edit(movement.key, changed)}
            onEarlier={
              i > 0
                ? () =>
                    setMovements((all) => all.toSpliced(i - 1, 2, movement, all[i - 1] ?? movement))
                : null
            }
            onRemove={() => setMovements((all) => all.filter(({ key }) => key !== movement.key))}
          />
        ))}
        <Fold title={t.campaignEvents} summary={events.map((event) => event.name).join(', ')}>
          <label className="field">
            {t.addCampaignEvent}
            <select
              value=""
              onChange={({ target }) => {
                const chosen = allEvents.find((one) => one.slug === target.value);
                if (chosen) setEvents((all) => [...all, chosen]);
              }}
            >
              <option value="">{t.chooseEvent}</option>
              {allEvents
                .filter((one) => !events.some((event) => event.slug === one.slug))
                .map((one) => (
                  <option key={one.slug} value={one.slug}>
                    {`${one.name} (${formatYear(one.first.year)})`}
                  </option>
                ))}
            </select>
            <small>{t.campaignEventsHint}</small>
          </label>
          {events.map((event) => (
            <p key={event.slug}>
              {`${event.name} (${formatYear(event.first.year)}) `}
              <button
                type="button"
                className="secondary"
                onClick={() => setEvents((all) => all.filter(({ slug }) => slug !== event.slug))}
              >
                {`${t.remove} ${event.name}`}
              </button>
            </p>
          ))}
        </Fold>
        {outside.length > 0 && (
          <output className="warning">
            {t.outOfCampaign.replace('{events}', outside.map((event) => event.name).join(', '))}
          </output>
        )}
        <Fold title={t.result} summary={result}>
          <Field
            label={t.howItEnded}
            name="result"
            maxLength={500}
            required={false}
            value={result}
            onChange={({ target }) => setResult(target.value)}
          />
        </Fold>
      </ChangeForm>

      <section className="map-column" aria-label={t.movements}>
        <LineMap
          tilesUrl={TILES_URL}
          year={when.from}
          before={before?.lines ?? null}
          lines={lines}
          directed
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

interface MovementFieldsProps {
  title: string;
  movement: Movement;
  onEdit: (changed: Partial<Movement>) => void;
  /** Nothing for the first one. */
  onEarlier: (() => void) | null;
  onRemove: () => void;
}
function MovementFields({ title, movement, onEdit, onEarlier, onRemove }: MovementFieldsProps) {
  const { key, name, line, departed, arrived, source } = movement;
  const which = title.toLowerCase();
  const reverse = () => onEdit({ line: { ...line, coordinates: line.coordinates.toReversed() } });
  return (
    <Fold
      title={title}
      summary={[name, formatPeriod(departed.year, arrived.year)].filter(Boolean).join(', ')}
    >
      <Field
        label={t.movementName}
        name={`movement${key}`}
        hint={t.movementNameHint}
        maxLength={200}
        required={false}
        value={name}
        onChange={({ target }) => onEdit({ name: target.value })}
      />
      <DateField
        label={t.departed}
        value={departed}
        onChange={(date) => onEdit({ departed: date })}
      />
      <DateField label={t.arrived} value={arrived} onChange={(date) => onEdit({ arrived: date })} />
      <label className="choice">
        <input
          type="checkbox"
          checked={!source}
          onChange={({ target }) =>
            onEdit({ source: target.checked ? null : { title: '', url: '', locator: '' } })
          }
        />
        {t.sameSource}
      </label>
      {source && (
        <>
          <Field
            label={t.sourceTitle}
            name={`movementSource${key}`}
            maxLength={300}
            value={source.title}
            onChange={({ target }) => onEdit({ source: { ...source, title: target.value } })}
          />
          <Field
            label={t.sourceUrl}
            name={`movementUrl${key}`}
            type="url"
            maxLength={2000}
            required={false}
            value={source.url}
            onChange={({ target }) => onEdit({ source: { ...source, url: target.value } })}
          />
          <Field
            label={t.locator}
            name={`movementLocator${key}`}
            maxLength={300}
            required={false}
            value={source.locator}
            onChange={({ target }) => onEdit({ source: { ...source, locator: target.value } })}
          />
        </>
      )}
      <button type="button" className="secondary" onClick={reverse}>
        {`${t.reverse} ${which}`}
      </button>
      {onEarlier && (
        <button type="button" className="secondary" onClick={onEarlier}>
          {`${t.earlier} ${which}`}
        </button>
      )}
      <button type="button" className="secondary" onClick={onRemove}>
        {`${t.remove} ${which}`}
      </button>
    </Fold>
  );
}
