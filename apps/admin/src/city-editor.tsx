import { type CitySince, operations } from '@histograph/contracts/panel';
import { type Place, PlaceMap } from '@histograph/map/editor';
import { useState } from 'react';
import { ask } from './api.ts';
import {
  ChangeForm,
  type ChangeOf,
  EntityFields,
  readEntity,
  TILES_URL,
  Tools,
  YearsFields,
} from './change-form.tsx';
import type { Entity } from './entity-picker.tsx';
import { ErrorMessage, Field, useAction } from './form.tsx';
import t from './i18n/es.json';

const SINCE: CitySince[] = ['FOUNDED', 'RECORDED', 'OCCUPIED', 'PERSON', 'CAPITAL'];

export function CityEditor({ change }: { change: ChangeOf<'CityChange'> | null }) {
  const readOnly = change !== null && !change.editable;
  const [isNew, setIsNew] = useState(change !== null && !change.slug);
  const [city, setCity] = useState<Entity | null>(
    change?.slug ? { slug: change.slug, name: change.name } : null,
  );
  const [from, setFrom] = useState(change?.from ?? 1);
  const [to, setTo] = useState(change?.to ?? new Date().getFullYear());
  const [since, setSince] = useState<CitySince>(change?.since ?? 'FOUNDED');
  /** As they are typed, because they can be half written. */
  const [longitude, setLongitude] = useState(String(change?.longitude ?? ''));
  const [latitude, setLatitude] = useState(String(change?.latitude ?? ''));
  const [tool, setTool] = useState<'choose' | 'place'>('choose');
  const [mapError, setMapError] = useState('');
  const reading = useAction();

  /** It starts from what the map has, so that only what is wrong has to change. */
  const choose = (chosen: Entity) => {
    if (readOnly || isNew) return;
    setCity(chosen);
    reading.run(async () => {
      const { entity } = await ask(operations.City, { slug: chosen.slug });
      if (!entity?.city) return;
      setFrom(entity.firstYear ?? from);
      setTo(entity.lastYear ?? to);
      setSince(entity.city.since);
      setLongitude(String(entity.city.longitude));
      setLatitude(String(entity.city.latitude));
      setTool('place');
    });
  };

  return (
    <div className="editor">
      <ChangeForm
        change={change}
        label={t.newChanges.ciudad}
        from={from}
        to={to}
        drawn={longitude + latitude}
        onSave={async (id, common, values) => {
          const { slug, fresh } = readEntity(isNew, city, values);
          const place = { longitude: Number(longitude), latitude: Number(latitude) };
          const input = { ...common, slug, newCity: fresh, ...place, since };
          const { saveCityChange } = await ask(operations.SaveCityChange, { id, change: input });
          return saveCityChange.id;
        }}
      >
        <EntityFields
          kind="CITY"
          change={change}
          isNew={isNew}
          onNew={(value) => {
            setIsNew(value);
            setTool(value ? 'place' : 'choose');
          }}
          entity={city}
          onChoose={choose}
        />
        <ErrorMessage>{reading.error || mapError}</ErrorMessage>
        <YearsFields from={from} to={to} onFrom={setFrom} onTo={setTo} />
        <fieldset>
          <legend>{t.place}</legend>
          <small>{t.placeHint}</small>
          <Field
            label={t.latitude}
            name="latitude"
            type="number"
            step="any"
            min={-90}
            max={90}
            value={latitude}
            onChange={({ target }) => setLatitude(target.value)}
          />
          <Field
            label={t.longitude}
            name="longitude"
            type="number"
            step="any"
            min={-180}
            max={180}
            value={longitude}
            onChange={({ target }) => setLongitude(target.value)}
          />
          <label className="field">
            {t.since}
            <select value={since} onChange={({ target }) => setSince(target.value as CitySince)}>
              {SINCE.map((value) => (
                <option key={value} value={value}>
                  {t.sinces[value]}
                </option>
              ))}
            </select>
          </label>
        </fieldset>
        <small>{t.stateOfCity}</small>
      </ChangeForm>

      <section className="map-column" aria-label={t.place}>
        {!readOnly && (
          <Tools
            tools={isNew ? { place: t.placeTools.place } : t.placeTools}
            tool={tool}
            onTool={setTool}
          />
        )}
        <PlaceMap
          tilesUrl={TILES_URL}
          year={from}
          place={toPlace(longitude, latitude)}
          tool={readOnly ? 'choose' : tool}
          onChoose={choose}
          onPlace={([x, y]) => {
            setLongitude(String(x));
            setLatitude(String(y));
          }}
          onError={(error) => {
            console.error(error);
            setMapError(t.mapFailed);
          }}
        />
      </section>
    </div>
  );
}

/** Nothing until both are typed and in the world. */
function toPlace(longitude: string, latitude: string): Place | null {
  if (!longitude || !latitude) return null;
  const [x, y] = [Number(longitude), Number(latitude)];
  return Math.abs(x) <= 180 && Math.abs(y) <= 90 ? [x, y] : null;
}
