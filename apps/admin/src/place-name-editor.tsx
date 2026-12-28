import { operations, type PlaceNameKind, type PlaceNamesQuery } from '@histograph/contracts/panel';
import { PlaceMap } from '@histograph/map/editor';
import { useEffect, useState } from 'react';
import { ApiError, ask } from './api.ts';
import { useBefore } from './before.ts';
import type { ChangeOf } from './change.ts';
import { ChangeForm, TILES_URL, YearsFields } from './change-form.tsx';
import { type Entity, EntityPicker } from './entity-picker.tsx';
import { ErrorMessage, Field, useAction } from './form.tsx';
import t from './i18n/es.json';
import { PointFields, toPlace, usePoint } from './point-fields.tsx';
import { formatYear } from './years.ts';

const KINDS: PlaceNameKind[] = ['TOPONYM', 'ETHNONYM'];
const toEntity = (slug: string | null, name: string | null): Entity | null =>
  slug ? { slug, name: name ?? slug } : null;

/** How a place or a people was called: a point, some years, and the state that used the name. */
export function PlaceNameEditor({ change }: { change: ChangeOf<'PlaceNameChange'> | null }) {
  const readOnly = change !== null && !change.editable;
  const before = useBefore();
  const [placeNames, setPlaceNames] = useState<PlaceNamesQuery['placeNames']>([]);
  /** Nothing for a new one. */
  const [slug, setSlug] = useState(change?.slug ?? '');
  const [kind, setKind] = useState<PlaceNameKind>(change?.placeKind ?? 'TOPONYM');
  const [name, setName] = useState(change?.placeName ?? '');
  const [englishName, setEnglishName] = useState(change?.placeEnglishName ?? '');
  const [holds, setHolds] = useState(change?.holds ?? true);
  const [from, setFrom] = useState(change?.from ?? 1);
  const [to, setTo] = useState(change?.to ?? 100);
  const { point, setPoint, placeAt } = usePoint(change);
  const [usedBy, setUsedBy] = useState(
    toEntity(change?.usedBySlug ?? null, change?.usedByName ?? null),
  );
  const [refersTo, setRefersTo] = useState(
    toEntity(change?.refersToSlug ?? null, change?.refersToName ?? null),
  );
  const [mapError, setMapError] = useState('');
  const { error, run } = useAction();
  // Only when the page opens.
  useEffect(() => {
    run(async () => setPlaceNames((await ask(operations.PlaceNames, {})).placeNames));
  }, []);

  /** It starts from what the map has, so that only what is wrong has to change. */
  const choose = (chosen: string) => {
    setSlug(chosen);
    if (!chosen) return setHolds(true);
    run(async () => {
      const { placeName } = await ask(operations.PlaceName, { slug: chosen });
      if (!placeName) return;
      setKind(placeName.kind);
      setName(placeName.name);
      setEnglishName(placeName.englishName ?? '');
      setFrom(placeName.from);
      setTo(placeName.to);
      placeAt([placeName.longitude, placeName.latitude]);
      setUsedBy(toEntity(placeName.usedBySlug, placeName.usedByName));
      setRefersTo(toEntity(placeName.refersToSlug, placeName.refersToName));
    });
  };

  return (
    <div className="editor">
      <ChangeForm
        change={change}
        label={t.newChanges.toponimo}
        from={from}
        to={to}
        drawn={[point.longitude, point.latitude, usedBy?.slug, refersTo?.slug].join()}
        onSave={async (id, common) => {
          if (!usedBy) throw new ApiError('NO_USED_BY', 'No state');
          const input = {
            ...common,
            ...{ slug: slug || null, kind, name, englishName, holds },
            ...{ longitude: Number(point.longitude), latitude: Number(point.latitude) },
            ...{ usedBy: usedBy.slug, refersTo: refersTo?.slug ?? null },
          };
          return (await ask(operations.SavePlaceNameChange, { id, change: input }))
            .savePlaceNameChange.id;
        }}
      >
        <ErrorMessage>{error || mapError}</ErrorMessage>
        <fieldset>
          <legend>{t.placeName}</legend>
          <label className="field">
            {t.whichPlaceName}
            <select value={slug} onChange={({ target }) => choose(target.value)}>
              <option value="">{t.newPlaceName}</option>
              {/* The one of an old change may no longer be on the map. */}
              {change?.slug && !placeNames.some((one) => one.slug === change.slug) && (
                <option value={change.slug}>{change.name}</option>
              )}
              {/* With the years, because several can be called the same. */}
              {placeNames.map((one) => (
                <option key={one.slug} value={one.slug}>
                  {`${one.name} (${t.placeNameKinds[one.kind].toLowerCase()}, ${formatYear(one.from)} – ${formatYear(one.to)})`}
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
                {value ? t.placeNameStays : t.placeNameGoes}
              </label>
            ))}
          <label className="field">
            {t.placeNameKind}
            <select value={kind} onChange={({ target }) => setKind(target.value as PlaceNameKind)}>
              {KINDS.map((value) => (
                <option key={value} value={value}>
                  {t.placeNameKindHints[value]}
                </option>
              ))}
            </select>
          </label>
          <Field
            label={t.spanishName}
            name="placeName"
            maxLength={200}
            value={name}
            onChange={({ target }) => setName(target.value)}
          />
          <Field
            label={t.optionalEnglishName}
            name="placeEnglishName"
            maxLength={200}
            required={false}
            value={englishName}
            onChange={({ target }) => setEnglishName(target.value)}
          />
        </fieldset>
        <YearsFields from={from} to={to} onFrom={setFrom} onTo={setTo} />
        <fieldset>
          <legend>{t.placeNameLinks}</legend>
          <EntityPicker
            kinds={['POLITY']}
            label={t.usedBy}
            hint={t.usedByHint}
            entity={usedBy}
            onChoose={setUsedBy}
          />
          <EntityPicker
            kinds={['CITY', 'REGION']}
            label={t.refersTo}
            hint={t.refersToHint}
            entity={refersTo}
            onChoose={setRefersTo}
          />
          {refersTo && (
            <button type="button" className="secondary" onClick={() => setRefersTo(null)}>
              {t.withoutRefersTo}
            </button>
          )}
        </fieldset>
        <fieldset>
          <legend>{t.place}</legend>
          <small>{t.placeHint}</small>
          <PointFields point={point} onPoint={setPoint} />
        </fieldset>
      </ChangeForm>

      <section className="map-column" aria-label={t.place}>
        <PlaceMap
          tilesUrl={TILES_URL}
          year={from}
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
