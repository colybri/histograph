import {
  type BatchesQuery,
  type BatchQuery,
  type ChangeFilter,
  operations,
} from '@histograph/contracts/panel';
import { useEffect, useState } from 'react';
import { ApiError, ask, sendFile } from './api.ts';
import { type Change, ChangeTable } from './change-table.tsx';
import { type Entity, EntityPicker } from './entity-picker.tsx';
import { ErrorMessage, Form, useAction } from './form.tsx';
import t from './i18n/es.json';
import { usePages } from './pages.ts';
import { formatDate } from './years.ts';

type Batch = NonNullable<BatchQuery['batch']>;
type Listed = BatchesQuery['batches'][number];

const REFRESH_MS = 1500;
const BATCHES_PAGE = 10;
const PAGE = 50;
/** The most that the API gives at once. */
const MAX_PAGE = 200;
const EXAMPLES = ['estados.geojson', 'ciudades.csv', 'relaciones.csv'];

const count = (total: number, [one, many]: string[]) => `${total} ${total === 1 ? one : many}`;
function describe({ status, total, drafts, inReview, published }: Omit<Listed, 'id'>): string {
  if (status !== 'DONE') return t.batchStatuses[status];
  return [
    count(total, t.changeCount),
    ...(drafts ? [count(drafts, t.countDrafts)] : []),
    ...(inReview ? [`${inReview} ${t.countInReview}`] : []),
    ...(published ? [count(published, t.countPublished)] : []),
  ].join(', ');
}
const author = ({ author, apiKey }: Pick<Listed, 'author' | 'apiKey'>) =>
  apiKey ? `${author} · ${t.withKey.toLowerCase()} ${apiKey}` : author;

/** The files that someone has sent, and what the panel prepared. Nothing if there is none. */
export function Batches({ filter }: { filter: ChangeFilter }) {
  const { list, error, busy, hasMore, more } = usePages<Listed>(
    BATCHES_PAGE,
    async (first, skip) => (await ask(operations.Batches, { first, skip, filter })).batches,
  );
  if (!list?.length) return <ErrorMessage>{error}</ErrorMessage>;
  return (
    <section aria-label={t.files}>
      <h2>{t.files}</h2>
      <table>
        <thead>
          <tr>
            <th scope="col">{t.file}</th>
            <th scope="col">{t.author}</th>
            <th scope="col">{t.status}</th>
          </tr>
        </thead>
        <tbody>
          {list.map((batch) => (
            <tr key={batch.id}>
              <th scope="row">
                <a href={`#/cambios/lote/${batch.id}`}>{batch.name}</a>
                {batch.kind !== 'FILE' && <small>{t.batchKinds[batch.kind].name}</small>}
              </th>
              <td>
                {author(batch)}
                <small>{formatDate(batch.createdAt)}</small>
              </td>
              <td>{describe(batch)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <ErrorMessage>{error}</ErrorMessage>
      {hasMore && (
        <button type="button" className="secondary" disabled={busy} onClick={more}>
          {t.moreFiles}
        </button>
      )}
    </section>
  );
}

export function UploadPage() {
  const [file, setFile] = useState<File>();
  const [found, setFound] = useState<Entity | null>(null);
  return (
    <>
      <p>
        <a href="#/cambios">{t.back}</a>
      </p>
      <h1>{t.upload}</h1>
      <p>{t.uploadHint}</p>
      <p>
        {t.examples}{' '}
        {EXAMPLES.map((name, index) => (
          <span key={name}>
            {index > 0 && ', '}
            <a href={`/ejemplos/${name}`} download>
              {name}
            </a>
          </span>
        ))}
      </p>
      <Form
        label={t.upload}
        submit={t.send}
        onSubmit={async () => {
          if (file) location.hash = `#/cambios/lote/${await sendFile(file)}`;
        }}
      >
        <label className="field">
          {t.file}
          <input
            type="file"
            required
            accept=".csv,.geojson,.json"
            onChange={({ target }) => setFile(target.files?.[0])}
          />
        </label>
      </Form>
      <h2>{t.findSlug}</h2>
      <div className="form">
        <EntityPicker label={t.findAny} hint={t.findSlugHint} entity={found} onChoose={setFound} />
      </div>
      <h2>{t.columns}</h2>
      <dl>
        {Object.entries(t.columnTexts).map(([names, text]) => (
          <div key={names}>
            <dt>{names}</dt>
            <dd>{text}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

/** What has happened with a file or with what the panel prepared, and its changes. */
export function BatchPage({ id }: { id: string }) {
  const [batch, setBatch] = useState<Batch | null>();
  const [changes, setChanges] = useState<Change[]>([]);
  const [note, setNote] = useState('');
  const { busy, error, run } = useAction();

  const load = async () => setBatch((await ask(operations.Batch, { id })).batch);
  const more = async (skip: number, first = PAGE) => {
    const page = await ask(operations.Changes, { batch: id, first, skip, filter: null });
    setChanges((all) => [...all.slice(0, skip), ...page.proposedChanges]);
  };
  /** Again the ones on the screen. */
  const refresh = () => more(0, Math.min(Math.max(changes.length, PAGE), MAX_PAGE));
  // The page has another key for each file.
  useEffect(() => void run(load), []);
  const waiting = batch?.status === 'WAITING';
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => load().catch(() => {}), REFRESH_MS);
    return () => clearInterval(timer);
  }, [waiting]);
  const done = batch?.status === 'DONE';
  useEffect(() => {
    if (done) run(() => more(0));
  }, [done]);

  const move = (step: Batch['steps'][number]) =>
    run(async () => {
      if (step === 'REJECT' && !note.trim()) throw new ApiError('NO_REASON', 'No reason');
      await ask(operations.StepBatch, { id, step, note });
      setNote('');
      // The rows first, so that the summary never says more than them.
      await refresh();
      await load();
    });

  return (
    <>
      <p>
        <a href="#/cambios">{t.back}</a>
      </p>
      <h1>{batch?.name ?? t.file}</h1>
      {batch && batch.kind !== 'FILE' && batch.drafts > 0 && (
        <p>{t.batchKinds[batch.kind].ready}</p>
      )}
      <ErrorMessage>{error || (batch === null ? t.fileNotFound : '')}</ErrorMessage>
      {batch === undefined && !error && <p>{t.loading}</p>}
      {batch && (
        <p>
          {author(batch)}, {formatDate(batch.createdAt)}
          <br />
          <strong role="status">{describe(batch)}</strong>
        </p>
      )}
      {batch?.status === 'FAILED' && (
        <>
          <p>{t.batchFailed}</p>
          <table aria-label={t.rowErrors}>
            <thead>
              <tr>
                <th scope="col">{t.row}</th>
                <th scope="col">{t.column}</th>
                <th scope="col">{t.rowProblem}</th>
              </tr>
            </thead>
            <tbody>
              {batch.errors.map(({ row, column, problem, message }) => (
                <tr key={`${row} ${column} ${problem}`}>
                  <th scope="row">{row ?? t.wholeFile}</th>
                  <td>{column}</td>
                  <td>
                    {t.rowProblems[problem]}
                    {problem === 'INVALID' && <small lang="en">{message}</small>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>
            <a className="button" href="#/cambios/fichero">
              {t.uploadAgain}
            </a>
          </p>
        </>
      )}
      {batch && batch.steps.length > 0 && (
        <section className="form" aria-label={t.batchKinds[batch.kind].steps}>
          <label className="field">
            {batch.steps.includes('REJECT') ? t.reviewNote : t.stepNote}
            <textarea
              rows={2}
              maxLength={2000}
              value={note}
              onChange={({ target }) => setNote(target.value)}
            />
          </label>
          <div className="actions">
            {batch.steps.map((step) => (
              <button
                key={step}
                type="button"
                className={step === 'SUBMIT' || step === 'PUBLISH' ? undefined : 'secondary'}
                disabled={busy}
                onClick={() => move(step)}
              >
                {t.batchSteps[step]}
              </button>
            ))}
          </div>
        </section>
      )}
      {changes.length > 0 && (
        <ChangeTable
          changes={changes}
          numbered={batch?.kind === 'FILE'}
          onChange={async () => {
            await load();
            await refresh();
          }}
        />
      )}
      {batch && changes.length > 0 && changes.length < batch.total && (
        <button
          type="button"
          className="secondary"
          disabled={busy}
          onClick={() => run(() => more(changes.length))}
        >
          {t.more}
        </button>
      )}
    </>
  );
}
