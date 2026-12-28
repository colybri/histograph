import { type BorderPrecision, operations } from '@histograph/contracts/panel';
import { BorderMap, type Shape, type Tool } from '@histograph/map/editor';
import { useState } from 'react';
import { ApiError, ask } from './api.ts';
import { useBefore } from './before.ts';
import type { ChangeOf } from './change.ts';
import {
  ChangeForm,
  EntityFields,
  readEntity,
  TILES_URL,
  Tools,
  useYears,
  YearsFields,
} from './change-form.tsx';
import type { Entity } from './entity-picker.tsx';
import { useAction } from './form.tsx';
import t from './i18n/es.json';
import { ShapeFields } from './shape-fields.tsx';
import { type Start, useStart } from './start.ts';
import { formatYear } from './years.ts';

const PRECISIONS: BorderPrecision[] = ['APPROXIMATE', 'MODERATE', 'LEGAL'];

interface Props {
  change: ChangeOf<'StateChange'> | null;
  start?: Start;
}
export const StateEditor = ({ change, ...props }: Props) => (
  <BordersEditor change={change} isRegion={change?.isRegion ?? false} {...props} />
);
export const RegionEditor = (props: Props) => <BordersEditor isRegion {...props} />;

/** A state and a region are the same here: borders with their years. */
function BordersEditor({ change, isRegion, start }: Props & { isRegion: boolean }) {
  const readOnly = change !== null && !change.editable;
  const before = useBefore();
  const [isNew, setIsNew] = useState(change !== null && !change.slug);
  const [state, setState] = useState<Entity | null>(
    change?.slug ? { slug: change.slug, name: change.name } : null,
  );
  /** The one pressed last, whose borders can be copied: not always the one that changes. */
  const [pressed, setPressed] = useState<Entity | null>(state);
  const years = useYears(change, start);
  const { from, to } = years;
  /** What the map has to show, once someone has looked for a state. */
  const [sight, setSight] = useState<Shape | null>(null);
  const [shapes, setShapes] = useState<(Shape | null)[]>([change?.borders ?? null]);
  const [tool, setTool] = useState<Tool>('choose');
  const [mapError, setMapError] = useState('');
  const copying = useAction();
  const finding = useAction();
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

  /** Takes the map to one that someone has looked for, in a year when it was there. */
  const find = (chosen: Entity, isStart = false) => {
    setState(chosen);
    setPressed(chosen);
    finding.run(async () => {
      const { slug } = chosen;
      const bordersIn = async (year: number) =>
        (await ask(operations.Borders, { slug, year })).entity?.borders;
      const now = await bordersIn(from);
      // Whoever comes to change the borders of some years wants to begin with them.
      if (now && isStart && start?.from !== undefined) return setShapes([now]);
      if (now) return setSight(now);
      const largest = (await ask(operations.Largest, { slug })).entity?.largest;
      if (!largest) return;
      years.propose(largest.from, largest.to);
      setSight((await bordersIn(largest.from)) ?? null);
    });
  };

  const startError = useStart(start?.entity, (chosen) => find(chosen, true));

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
          const isCulture = !isRegion && values.isCulture === 'on';
          const newState = fresh && { ...fresh, isRegion, isCulture };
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
          onChoose={(chosen) => find(chosen)}
        />
        <YearsFields
          ref={years.fields}
          from={from}
          to={to}
          onFrom={years.setFrom}
          onTo={years.setTo}
        />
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
          <ShapeFields
            shapes={shapes}
            onShapes={setShapes}
            error={mapError || copying.error || finding.error || startError}
          />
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
          year={before?.year ?? from}
          before={before?.borders ?? null}
          shape={shape}
          sight={sight}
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
