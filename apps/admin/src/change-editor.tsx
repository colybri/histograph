import { type BorderPrecision, type ChangeQuery, operations } from '@histograph/contracts/panel';
import { BorderMap, readShape, type Shape, type Tool } from '@histograph/map/editor';
import { useEffect, useState } from 'react';
import { ApiError, ask } from './api.ts';
import { ErrorMessage, Field, Form, useAction, YearField } from './form.tsx';
import t from './i18n/es.json';
import { type State, StatePicker } from './state-picker.tsx';
import { formatYear } from './years.ts';

const TILES_URL = import.meta.env.VITE_TILES_URL ?? 'http://localhost:8333/tiles';
const TOOLS: Tool[] = ['choose', 'add', 'remove'];
const PRECISIONS: BorderPrecision[] = ['APPROXIMATE', 'MODERATE', 'LEGAL'];
type Change = NonNullable<ChangeQuery['change']>;

/** Loads the change, if it is not a new one, before its form opens. */
export default function ChangeEditor({ id }: { id: string | null }) {
  const [change, setChange] = useState<Change | null>();
  const { error, run } = useAction();
  // The page has another key for each change.
  useEffect(() => {
    if (id) run(async () => setChange((await ask(operations.Change, { id })).change));
  }, []);

  return (
    <>
      <p>
        <a href="#/cambios">{t.back}</a>
      </p>
      <h1>{change?.name ?? t.newChange}</h1>
      <ErrorMessage>{error || (id && change === null ? t.notFound : '')}</ErrorMessage>
      {id && change === undefined && !error && <p>{t.loading}</p>}
      {(!id || change) && <Editor change={change ?? null} />}
    </>
  );
}

function Editor({ change }: { change: Change | null }) {
  const readOnly = change !== null && !change.editable;
  const [id, setId] = useState(change?.id ?? null);
  const [isNew, setIsNew] = useState(change !== null && !change.slug);
  const [state, setState] = useState<State | null>(
    change?.slug ? { slug: change.slug, name: change.name } : null,
  );
  /** The one pressed last, whose borders can be copied: not always the one that changes. */
  const [pressed, setPressed] = useState<State | null>(state);
  const [from, setFrom] = useState(change?.from ?? 1);
  const [to, setTo] = useState(change?.to ?? 100);
  const [shapes, setShapes] = useState<(Shape | null)[]>([change?.borders ?? null]);
  const [tool, setTool] = useState<Tool>('choose');
  const [saved, setSaved] = useState(false);
  const [mapError, setMapError] = useState('');
  const copying = useAction();
  const shape = shapes.at(-1) ?? null;

  const draw = (next: Shape | null) => {
    setSaved(false);
    setMapError('');
    setShapes((all) => [...all, next]);
  };
  const choose = (chosen: State) => {
    if (readOnly) return;
    setPressed(chosen);
    // Once there is one, pressing another serves to copy its borders.
    setState((current) => current ?? chosen);
  };

  const save = async (values: Record<string, string>) => {
    setSaved(false);
    if (!isNew && !state) throw new ApiError('NO_STATE', 'No state');
    if (!shape) throw new ApiError('NO_BORDERS', 'No borders');
    if (to < from) throw new ApiError('WRONG_YEARS', 'Wrong years');
    const { name = '', englishName = '', wikidataId = '', precision, note = '' } = values;
    const { sourceTitle = '', sourceUrl = '', locator = '' } = values;
    const { saveStateChange } = await ask(operations.SaveStateChange, {
      id,
      change: {
        slug: isNew ? null : (state?.slug ?? null),
        newState: isNew ? { name, englishName, wikidataId } : null,
        from,
        to,
        borderPrecision: precision as BorderPrecision,
        borders: shape,
        source: { title: sourceTitle, url: sourceUrl, locator },
        note,
      },
    });
    setSaved(true);
    // From now on it is this one that is saved, and the one that opens if the page loads again.
    setId(saveStateChange.id);
    history.replaceState(history.state, '', `#/cambios/${saveStateChange.id}`);
  };

  return (
    <div className="editor">
      <Form label={t.newChange} submit={t.saveDraft} disabled={readOnly} onSubmit={save}>
        {readOnly && <p className="message">{t.notEditable}</p>}
        <fieldset disabled={readOnly}>
          <legend>{t.which}</legend>
          {[false, true].map((value) => (
            <label key={String(value)} className="choice">
              <input
                type="radio"
                name="isNew"
                checked={isNew === value}
                onChange={() => setIsNew(value)}
              />
              {value ? t.newState : t.existing}
            </label>
          ))}
          {isNew ? (
            <>
              <Field
                label={t.spanishName}
                name="name"
                maxLength={200}
                defaultValue={change?.slug ? '' : change?.name}
              />
              <Field
                label={t.englishName}
                name="englishName"
                maxLength={200}
                defaultValue={change?.englishName ?? ''}
              />
              <Field
                label={t.wikidataId}
                name="wikidataId"
                hint={t.wikidataHint}
                pattern="Q[1-9][0-9]*"
                required={false}
                defaultValue={change?.wikidataId ?? ''}
              />
            </>
          ) : (
            <StatePicker
              state={state}
              onChoose={(chosen) => {
                setState(chosen);
                setPressed(chosen);
              }}
            />
          )}
        </fieldset>

        <fieldset disabled={readOnly}>
          <legend>{t.when}</legend>
          <YearField label={t.from} value={from} onChange={setFrom} />
          <YearField label={t.to} value={to} onChange={setTo} />
        </fieldset>

        <fieldset disabled={readOnly}>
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

        <fieldset disabled={readOnly}>
          <legend>{t.source}</legend>
          <Field
            label={t.sourceTitle}
            name="sourceTitle"
            hint={t.sourceTitleHint}
            maxLength={300}
            defaultValue={change?.sourceTitle}
          />
          <Field
            label={t.sourceUrl}
            name="sourceUrl"
            type="url"
            maxLength={2000}
            required={false}
            defaultValue={change?.sourceUrl ?? ''}
          />
          <Field
            label={t.locator}
            name="locator"
            maxLength={300}
            required={false}
            defaultValue={change?.locator}
          />
          <label className="field">
            {t.note}
            <textarea name="note" rows={3} maxLength={2000} defaultValue={change?.note} />
          </label>
        </fieldset>
        <p role="status">{saved && t.draftSaved}</p>
      </Form>

      <section className="map-column" aria-label={t.bordersTitle}>
        {!readOnly && (
          <fieldset className="tools">
            <legend>{t.tool}</legend>
            {TOOLS.map((value) => (
              <label key={value} className="choice">
                <input
                  type="radio"
                  name="tool"
                  checked={tool === value}
                  onChange={() => setTool(value)}
                />
                {t.tools[value]}
              </label>
            ))}
          </fieldset>
        )}
        <BorderMap
          tilesUrl={TILES_URL}
          year={from}
          shape={shape}
          tool={readOnly ? 'choose' : tool}
          onChoose={choose}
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
