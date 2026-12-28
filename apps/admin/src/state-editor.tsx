import { type BorderPrecision, operations } from '@histograph/contracts/panel';
import { BorderMap, type Shape, type Tool } from '@histograph/map/editor';
import { useState } from 'react';
import { ApiError, ask } from './api.ts';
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
import { useAction } from './form.tsx';
import t from './i18n/es.json';
import { ShapeFields } from './shape-fields.tsx';
import { formatYear } from './years.ts';

const PRECISIONS: BorderPrecision[] = ['APPROXIMATE', 'MODERATE', 'LEGAL'];

interface Props {
  change: ChangeOf<'StateChange'> | null;
}
export const StateEditor = ({ change }: Props) => (
  <BordersEditor change={change} isRegion={change?.isRegion ?? false} />
);
export const RegionEditor = ({ change }: Props) => <BordersEditor change={change} isRegion />;

/** A state and a region are the same here: borders with their years. */
function BordersEditor({ change, isRegion }: Props & { isRegion: boolean }) {
  const readOnly = change !== null && !change.editable;
  const [isNew, setIsNew] = useState(change !== null && !change.slug);
  const [state, setState] = useState<Entity | null>(
    change?.slug ? { slug: change.slug, name: change.name } : null,
  );
  /** The one pressed last, whose borders can be copied: not always the one that changes. */
  const [pressed, setPressed] = useState<Entity | null>(state);
  const [from, setFrom] = useState(change?.from ?? 1);
  const [to, setTo] = useState(change?.to ?? 100);
  const [shapes, setShapes] = useState<(Shape | null)[]>([change?.borders ?? null]);
  const [tool, setTool] = useState<Tool>('choose');
  const [mapError, setMapError] = useState('');
  const copying = useAction();
  const shape = shapes.at(-1) ?? null;

  const draw = (next: Shape | null) => {
    setMapError('');
    setShapes((all) => [...all, next]);
  };
  const press = (chosen: Entity & { region: boolean }) => {
    if (readOnly) return;
    setPressed(chosen);
    // Once there is one, pressing another serves to copy its borders.
    if (chosen.region === isRegion) setState((current) => current ?? chosen);
  };

  return (
    <div className="editor">
      <ChangeForm
        change={change}
        label={isRegion ? t.newChanges.region : t.newChanges.estado}
        from={from}
        to={to}
        drawn={shape}
        onSave={async (id, common, values) => {
          const { slug, fresh } = readEntity(isNew, state, values);
          if (!shape) throw new ApiError('NO_BORDERS', 'No borders');
          const borderPrecision = values.precision as BorderPrecision;
          const newState = fresh && { ...fresh, isRegion };
          const input = { ...common, slug, newState, borderPrecision, borders: shape };
          const { saveStateChange } = await ask(operations.SaveStateChange, { id, change: input });
          return saveStateChange.id;
        }}
      >
        <EntityFields
          kind={isRegion ? 'REGION' : 'POLITY'}
          change={change}
          isNew={isNew}
          onNew={setIsNew}
          entity={state}
          onChoose={(chosen) => {
            setState(chosen);
            setPressed(chosen);
          }}
        />
        <YearsFields from={from} to={to} onFrom={setFrom} onTo={setTo} />
        <fieldset>
          <legend>{t.bordersTitle}</legend>
          <small>{t.bordersHint}</small>
          {isRegion && <small>{t.regionHint}</small>}
          {pressed && (
            <button
              type="button"
              className="secondary"
              disabled={copying.busy}
              onClick={() =>
                copying.run(async () => {
                  const { slug } = pressed;
                  const { entity } = await ask(operations.Borders, { slug, year: from });
                  if (entity?.borders) draw(entity.borders);
                  else setMapError(t.noBorders);
                })
              }
            >
              {t.copyBorders} {pressed.name} {t.inYear} {formatYear(from)}
            </button>
          )}
          <ShapeFields shapes={shapes} onShapes={setShapes} error={mapError || copying.error} />
          <label className="field">
            {t.precision}
            <select name="precision" defaultValue={change?.borderPrecision ?? 'APPROXIMATE'}>
              {PRECISIONS.map((precision) => (
                <option key={precision} value={precision}>
                  {t.precisions[precision]}
                </option>
              ))}
            </select>
          </label>
        </fieldset>
      </ChangeForm>

      <section className="map-column" aria-label={t.bordersTitle}>
        {!readOnly && <Tools tools={t.borderTools} tool={tool} onTool={setTool} />}
        <BorderMap
          tilesUrl={TILES_URL}
          year={from}
          shape={shape}
          tool={readOnly ? 'choose' : tool}
          onChoose={press}
          onDraw={draw}
          onError={(error) => {
            console.error(error);
            setMapError(t.mapFailed);
          }}
        />
      </section>
    </div>
  );
}
