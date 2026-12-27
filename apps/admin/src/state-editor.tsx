import { type BorderPrecision, operations } from '@histograph/contracts/panel';
import { BorderMap, readShape, type Shape, type Tool } from '@histograph/map/editor';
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
import { ErrorMessage, useAction } from './form.tsx';
import t from './i18n/es.json';
import { formatYear } from './years.ts';

const PRECISIONS: BorderPrecision[] = ['APPROXIMATE', 'MODERATE', 'LEGAL'];

export function StateEditor({ change }: { change: ChangeOf<'StateChange'> | null }) {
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
  const press = (chosen: Entity) => {
    if (readOnly) return;
    setPressed(chosen);
    // Once there is one, pressing another serves to copy its borders.
    setState((current) => current ?? chosen);
  };

  return (
    <div className="editor">
      <ChangeForm
        change={change}
        label={t.newChanges.estado}
        from={from}
        to={to}
        drawn={shape}
        onSave={async (id, common, values) => {
          const { slug, fresh } = readEntity(isNew, state, values);
          if (!shape) throw new ApiError('NO_BORDERS', 'No borders');
          const borderPrecision = values.precision as BorderPrecision;
          const input = { ...common, slug, newState: fresh, borderPrecision, borders: shape };
          const { saveStateChange } = await ask(operations.SaveStateChange, { id, change: input });
          return saveStateChange.id;
        }}
      >
        <EntityFields
          kind="POLITY"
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
          <div className="actions">
            <button
              type="button"
              className="secondary"
              disabled={shapes.length < 2}
              onClick={() => setShapes((all) => all.slice(0, -1))}
            >
              {t.undo}
            </button>
            <button
              type="button"
              className="secondary"
              disabled={!shape}
              onClick={() => draw(null)}
            >
              {t.clear}
            </button>
          </div>
          <p role="status">{shape ? t.drawn : t.notDrawn}</p>
          <ErrorMessage>{mapError || copying.error}</ErrorMessage>
          <PasteShape onPaste={draw} />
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

/** For whoever has the borders in a file, or cannot draw with a pointer. */
function PasteShape({ onPaste }: { onPaste: (shape: Shape) => void }) {
  const [text, setText] = useState('');
  const [wrong, setWrong] = useState(false);
  return (
    <details>
      <summary>{t.pasteTitle}</summary>
      <label className="field">
        {t.geojson}
        <textarea
          rows={4}
          spellCheck={false}
          value={text}
          onChange={({ target }) => setText(target.value)}
        />
      </label>
      <ErrorMessage>{wrong ? t.wrongGeojson : ''}</ErrorMessage>
      <button
        type="button"
        className="secondary"
        onClick={() => {
          const shape = readShape(text);
          setWrong(!shape);
          if (!shape) return;
          onPaste(shape);
          setText('');
        }}
      >
        {t.paste}
      </button>
    </details>
  );
}
