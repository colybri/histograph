import { operations } from '@histograph/contracts/panel';
import { lazy, Suspense, useMemo, useRef, useState } from 'react';
import { ApiError, ask, sendFile } from './api.ts';
import { ErrorMessage, Field, useAction } from './form.tsx';
import t from './i18n/es.json';
import { FileSection } from './import-file.tsx';
import { ImportHelp } from './import-help.tsx';
import {
  type CommonSettings,
  freshSettings,
  type ImportFile,
  type Item,
  outsideBorders,
  type Problem,
  readItems,
  readTable,
  toGeoJson,
} from './import-rows.ts';
import { leaveSaved, mayLeave, useUnsaved } from './unsaved.ts';
import { formatPeriod } from './years.ts';

// It brings the whole map with it.
const ImportPreview = lazy(() => import('./import-preview.tsx'));

const MAX_ROWS = 2000;
const WAIT_MS = 1000;
/** With more, whoever corrects the file has enough to begin. */
const MAX_LISTED = 20;
const texts = t.import;

interface Listed {
  file: string;
  row: number | null;
  column: string | null;
  text: string;
}
let lastKey = 0;

const START: CommonSettings = {
  ...{ sourceTitle: '', sourceUrl: '', locator: '' },
  ...{ precision: 'approximate', negatives: 'bc', hold: true },
};
const describe = ({ file, row, field, trouble }: Problem): Listed => ({
  ...{ file, row, column: field && texts.fields[field] },
  text: texts.troubles[trouble],
});

/** Files of other people: what each column is, how they would look, and saving them as drafts. */
export function ImportPage() {
  const [files, setFiles] = useState<ImportFile[]>([]);
  const [common, setCommon] = useState(START);
  const [unread, setUnread] = useState<string[]>([]);
  const [refused, setRefused] = useState<Listed[]>([]);
  const [isOver, setIsOver] = useState(false);
  const { busy, error, run } = useAction();
  const input = useRef<HTMLInputElement>(null);
  useUnsaved(files.length > 0);

  const { items, problems, gaps } = useMemo(() => readItems(files, common), [files, common]);
  const outside = useMemo(() => outsideBorders(items), [items]);
  const unknown = files.filter(({ settings }) => !settings.content);
  const listed = refused.length ? refused : problems.map(describe);
  const total = files.reduce(
    (sum, { table, settings }) => sum + (settings.content ? table.rows.length : 0),
    0,
  );
  const hasNegatives = files.some(({ table, settings }) =>
    table.rows.some(({ values }) =>
      Object.entries(values).some(
        ([column, value]) =>
          ['from', 'to'].includes(settings.mapping[column] ?? '') && /^\s*[-−–]\d/.test(value),
      ),
    ),
  );
  const hasLand = items.some(({ geometry }) => geometry && geometry.type !== 'Point');

  const edit = (change: Partial<CommonSettings>) => {
    setRefused([]);
    setCommon((all) => ({ ...all, ...change }));
  };
  const add = (chosen: Iterable<File>) =>
    run(async () => {
      const failed: string[] = [];
      const read: ImportFile[] = [];
      for (const file of chosen) {
        try {
          const table = readTable(file.name, new Uint8Array(await file.arrayBuffer()));
          read.push({ key: ++lastKey, table, settings: freshSettings(table) });
        } catch {
          failed.push(file.name);
        }
      }
      setUnread(failed);
      setRefused([]);
      // The same file again is the corrected one.
      const names = read.map(({ table }) => table.name);
      setFiles((all) => [...all.filter(({ table }) => !names.includes(table.name)), ...read]);
    });

  const save = () =>
    run(async () => {
      setRefused([]);
      const name = files.map(({ table }) => table.name).join(', ');
      const id = await sendFile(new File([toGeoJson(items)], `${name.slice(0, 180)}.geojson`));
      for (;;) {
        const { batch } = await ask(operations.Batch, { id });
        if (!batch) throw new ApiError('UNKNOWN', 'The batch has disappeared');
        if (batch.status === 'DONE') break;
        if (batch.status === 'FAILED') {
          return setRefused(
            batch.errors.map((wrong) => ({ ...find(items, wrong.row), ...toText(wrong) })),
          );
        }
        await new Promise((resolve) => setTimeout(resolve, WAIT_MS));
      }
      leaveSaved(`#/cambios/lote/${id}`);
    });

  return (
    <>
      <p>
        <a href="#/cambios">{t.back}</a>
      </p>
      <h1>{t.upload}</h1>
      <p>{texts.hint}</p>
      <section
        className={isOver ? 'drop over' : 'drop'}
        aria-label={texts.files}
        onDragOver={(event) => {
          event.preventDefault();
          setIsOver(true);
        }}
        onDragLeave={() => setIsOver(false)}
        onDrop={(event) => {
          event.preventDefault();
          setIsOver(false);
          add([...event.dataTransfer.files]);
        }}
      >
        <label className="field">
          <strong>{texts.drop}</strong>
          <input
            ref={input}
            type="file"
            multiple
            accept=".csv,.geojson,.json"
            disabled={busy}
            onChange={({ target }) => {
              add([...(target.files ?? [])]);
              // So that the same one can be chosen again once it is corrected.
              target.value = '';
            }}
          />
          <small>{texts.dropHint}</small>
        </label>
      </section>
      {unread.length > 0 && <ErrorMessage>{`${texts.unread} ${unread.join(', ')}.`}</ErrorMessage>}
      <ImportHelp />
      {files.length > 0 && (
        <div className="editor import">
          <div className="form">
            {files.map((file) => (
              <FileSection
                key={file.key}
                file={file}
                onChange={(settings) => {
                  setRefused([]);
                  setFiles((all) =>
                    all.map((one) => (one.key === file.key ? { ...one, settings } : one)),
                  );
                }}
                onRemove={() => {
                  setRefused([]);
                  setFiles((all) => all.filter(({ key }) => key !== file.key));
                }}
              />
            ))}
            <fieldset>
              <legend>{texts.common}</legend>
              <small>{texts.commonHint}</small>
              <Field
                label={texts.fields.sourceTitle}
                hint={t.sourceTitleHint}
                name="sourceTitle"
                maxLength={300}
                value={common.sourceTitle}
                onChange={({ target }) => edit({ sourceTitle: target.value })}
              />
              <Field
                label={`${texts.fields.sourceUrl} ${texts.optional}`}
                name="sourceUrl"
                type="url"
                required={false}
                value={common.sourceUrl}
                onChange={({ target }) => edit({ sourceUrl: target.value })}
              />
              <Field
                label={`${texts.fields.locator} ${texts.optional}`}
                name="locator"
                required={false}
                maxLength={300}
                value={common.locator}
                onChange={({ target }) => edit({ locator: target.value })}
              />
              {hasLand && (
                <label className="field">
                  {texts.fields.precision}
                  <select
                    value={common.precision}
                    onChange={({ target }) => edit({ precision: target.value })}
                  >
                    {Object.entries(t.precisions).map(([code, name]) => (
                      <option key={code} value={code.toLowerCase()}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {hasNegatives && (
                <label className="field">
                  {texts.negatives}
                  <select
                    value={common.negatives}
                    onChange={({ target }) =>
                      edit({ negatives: target.value as CommonSettings['negatives'] })
                    }
                  >
                    <option value="bc">{texts.negativeIsBc}</option>
                    <option value="astronomical">{texts.negativeIsAstronomical}</option>
                  </select>
                </label>
              )}
              {gaps.length > 0 && (
                <label className="choice">
                  <input
                    type="checkbox"
                    checked={common.hold}
                    onChange={({ target }) => edit({ hold: target.checked })}
                  />
                  {texts.hold}
                </label>
              )}
            </fieldset>
            <section aria-label={texts.before}>
              <h2>{texts.before}</h2>
              <ul>
                <li>
                  {items.length} {texts.ofRows} {total} {texts.ready}
                </li>
                {total > MAX_ROWS && <li>{t.rowProblems.TOO_MANY}</li>}
                {unknown.map(({ key, table }) => (
                  <li key={key}>
                    {table.name}: {texts.notYet}
                  </li>
                ))}
                {gaps.map(({ title, from, to }) => (
                  <li key={`${title} ${from}`}>
                    {title}: {texts.gap} {formatPeriod(from, to)}{' '}
                    {common.hold ? texts.held : texts.notHeld}
                  </li>
                ))}
                {outside.length > 0 && (
                  <li>
                    {texts.outside} {outside.map(({ title }) => title).join(', ')}.
                  </li>
                )}
              </ul>
              {listed.length > 0 && (
                <>
                  <p>
                    <strong>{texts.toCorrect}</strong>
                  </p>
                  <ul>
                    {listed.slice(0, MAX_LISTED).map(({ file, row, column, text }) => (
                      <li key={`${file} ${row} ${column} ${text}`}>
                        {file}
                        {row !== null && `, ${t.row.toLowerCase()} ${row}`}
                        {column && `, ${column}`}: {text}
                      </li>
                    ))}
                  </ul>
                  {listed.length > MAX_LISTED && (
                    <p>
                      {texts.andMore} {listed.length - MAX_LISTED}.
                    </p>
                  )}
                </>
              )}
            </section>
            <div className="save">
              <ErrorMessage>{error || (refused.length ? texts.refused : '')}</ErrorMessage>
              <button
                type="button"
                disabled={busy || !items.length || problems.length > 0 || total > MAX_ROWS}
                onClick={save}
              >
                {texts.save}
              </button>
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => mayLeave() && setFiles([])}
              >
                {texts.clear}
              </button>
              <span role="status">
                {busy
                  ? texts.saving
                  : problems.length
                    ? `${texts.toCorrect} ${problems.length}`
                    : texts.asDrafts}
              </span>
            </div>
          </div>
          {items.some(({ geometry }) => geometry) ? (
            <Suspense fallback={<p>{t.loading}</p>}>
              <ImportPreview items={items} />
            </Suspense>
          ) : (
            <p>{texts.noPreview}</p>
          )}
        </div>
      )}
    </>
  );
}

/** Where the row that the API has refused comes from. */
const find = (items: readonly Item[], row: number | null) => {
  const item = row === null ? undefined : items[row - 1];
  return { file: item?.file ?? t.wholeFile, row: item?.row ?? null };
};
const toText = ({
  column,
  problem,
  message,
}: {
  column: string | null;
  problem: keyof typeof t.rowProblems;
  message: string;
}) => ({
  column: column && (column in texts.fields ? texts.fields[column as 'name'] : column),
  text: problem === 'INVALID' ? `${t.rowProblems.INVALID} (${message})` : t.rowProblems[problem],
});
