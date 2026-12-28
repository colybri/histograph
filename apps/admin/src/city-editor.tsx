import { type CitySince, operations } from '@histograph/contracts/panel';
import { PlaceMap } from '@histograph/map/editor';
import { useState } from 'react';
import { ask } from './api.ts';
import { useBefore } from './before.ts';
import type { ChangeOf } from './change.ts';
import {
  ChangeForm,
  EntityFields,
  readEntity,
  TILES_URL,
  Tools,
  YearsFields,
} from './change-form.tsx';
import type { Entity } from './entity-picker.tsx';
import { ErrorMessage, useAction } from './form.tsx';
import t from './i18n/es.json';
import { PointFields, toPlace, usePoint } from './point-fields.tsx';
import { type Start, useStart } from './start.ts';

const SINCE: CitySince[] = ['FOUNDED', 'RECORDED', 'OCCUPIED', 'PERSON', 'CAPITAL'];

interface Props {
  change: ChangeOf<'CityChange'> | null;
  start?: Start;
}
export const CityEditor = ({ change, ...props }: Props) => (
  <PlaceEditor change={change} isSite={change?.isSite ?? false} {...props} />
);
export const SiteEditor = (props: Props) => <PlaceEditor isSite {...props} />;

function PlaceEditor({ change, isSite, start }: Props & { isSite: boolean }) {
  const tools = isSite ? t.siteTools : t.placeTools;
  const readOnly = change !== null && !change.editable;
  const before = useBefore();
  const [isNew, setIsNew] = useState(change !== null && !change.slug);
  const [city, setCity] = useState<Entity | null>(
    change?.slug ? { slug: change.slug, name: change.name } : null,
  );
  const [from, setFrom] = useState(change?.from ?? 1);
  const [to, setTo] = useState(change?.to ?? new Date().getFullYear());
  const [since, setSince] = useState<CitySince>(change?.since ?? (isSite ? 'OCCUPIED' : 'FOUNDED'));
  const { point, setPoint, placeAt } = usePoint(change);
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
      placeAt([entity.city.longitude, entity.city.latitude]);
      setTool('place');
    });
  };
  const startError = useStart(start?.entity, choose);

  return (
    <div className="editor">
      <ChangeForm
        change={change}
        label={isSite ? t.newChanges.yacimiento : t.newChanges.ciudad}
        from={from}
        to={to}
        drawn={point.longitude + point.latitude}
        onSave={async (id, common, values) => {
          const { slug, fresh } = readEntity(isNew, city, values);
          const place = { longitude: Number(point.longitude), latitude: Number(point.latitude) };
          const input = {
            ...common,
            slug,
            newCity: fresh && { ...fresh, isSite },
            ...place,
            since,
          };
          const { saveCityChange } = await ask(operations.SaveCityChange, { id, change: input });
          return saveCityChange.id;
        }}
      >
        <EntityFields
          kind={isSite ? 'SITE' : 'CITY'}
          change={change}
          isNew={isNew}
          onNew={(value) => {
            setIsNew(value);
            setTool(value ? 'place' : 'choose');
          }}
          entity={city}
          onChoose={choose}
        />
        <ErrorMessage>{reading.error || startError || mapError}</ErrorMessage>
        <YearsFields from={from} to={to} onFrom={setFrom} onTo={setTo} />
        <fieldset>
          <legend>{t.place}</legend>
          <small>{t.placeHint}</small>
          <PointFields point={point} onPoint={setPoint} />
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
          <Tools tools={isNew ? { place: tools.place } : tools} tool={tool} onTool={setTool} />
        )}
        <PlaceMap
          tilesUrl={TILES_URL}
          year={from}
          kind={isSite ? 'sites' : 'cities'}
          before={before?.place ?? null}
          place={toPlace(point)}
          tool={readOnly ? 'choose' : tool}
          onChoose={choose}
          onPlace={placeAt}
          onError={(error) => {
            console.error(error);
            setMapError(t.mapFailed);
          }}
        />
      </section>
    </div>
  );
}
