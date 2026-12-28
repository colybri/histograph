import { type ChangeFilter, type ChangeStatus, operations } from '@histograph/contracts/panel';
import { useEffect, useState } from 'react';
import { ask } from './api.ts';
import { Batches } from './batches.tsx';
import { type Change, ChangeTable } from './change-table.tsx';
import { CardFinder } from './entity-picker.tsx';
import { ErrorMessage } from './form.tsx';
import t from './i18n/es.json';
import { usePages } from './pages.ts';

const PAGE = 50;
/** What someone types before stopping for a moment is not worth a request. */
const PAUSE_MS = 250;

/** It stays while the panel is open, so that coming back from a change does not lose it. */
let lastFilter: ChangeFilter = { text: '', status: null, mine: false, about: null };

export function Changes({ canCreate }: { canCreate: boolean }) {
  const [filter, setFilter] = useState(lastFilter);
  /** The one of the lists, which waits for whoever types. */
  const [asked, setAsked] = useState(filter);
  useEffect(() => {
    lastFilter = filter;
    const timer = setTimeout(() => setAsked(filter), PAUSE_MS);
    return () => clearTimeout(timer);
  }, [filter]);
  const change = (part: Partial<ChangeFilter>) => setFilter((all) => ({ ...all, ...part }));
  const key = JSON.stringify(asked);

  return (
    <>
      <h1>{t.changes}</h1>
      <p>{t.changesHint}</p>
      {canCreate && (
        <>
          <CardFinder />
          <nav className="menu" aria-label={t.newChange}>
            {t.newChangeGroups.map(({ name, pages }) => (
              <section key={name} aria-label={name}>
                <h2>{name}</h2>
                <ul>
                  {pages.map((page) => (
                    <li key={page}>
                      <a href={`#/cambios/${page}`}>
                        {t.newChanges[page as keyof typeof t.newChanges]}
                      </a>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            <section aria-label={t.severalAtOnce}>
              <h2>{t.severalAtOnce}</h2>
              <ul>
                <li>
                  <a href="#/cambios/fichero">{t.upload}</a>
                </li>
              </ul>
            </section>
          </nav>
          <h2>{t.madeChanges}</h2>
        </>
      )}
      <search className="form row" aria-label={t.filter}>
        <label className="field">
          {t.findChange}
          <input
            type="search"
            autoComplete="off"
            maxLength={100}
            value={filter.text ?? ''}
            onChange={({ target }) => change({ text: target.value })}
          />
        </label>
        <label className="field">
          {t.status}
          <select
            value={filter.status ?? ''}
            onChange={({ target }) =>
              change({ status: (target.value || null) as ChangeStatus | null })
            }
          >
            <option value="">{t.anyStatus}</option>
            {Object.entries(t.statuses).map(([status, name]) => (
              <option key={status} value={status}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label className="choice">
          <input
            type="checkbox"
            checked={Boolean(filter.mine)}
            onChange={({ target }) => change({ mine: target.checked })}
          />
          {t.onlyMine}
        </label>
      </search>
      <Batches key={`files ${key}`} filter={asked} />
      <SingleChanges key={key} filter={asked} />
    </>
  );
}

/** With a text, also the ones of a file, because whoever looks for a name does not know that. */
function SingleChanges({ filter }: { filter: ChangeFilter }) {
  const { list, error, busy, hasMore, more, refresh } = usePages<Change>(
    PAGE,
    async (first, skip) =>
      (await ask(operations.Changes, { first, skip, batch: null, filter })).proposedChanges,
  );
  const isFiltered = Boolean(filter.text?.trim() || filter.status || filter.mine);
  return (
    <section aria-label={t.changes}>
      <h2>{filter.text?.trim() ? t.foundChanges : t.singleChanges}</h2>
      <ErrorMessage>{error}</ErrorMessage>
      {!list && !error && <p>{t.loading}</p>}
      {list?.length === 0 && <p role="status">{isFiltered ? t.nothingLikeThat : t.noChanges}</p>}
      {list && list.length > 0 && <ChangeTable changes={list} onChange={refresh} />}
      {hasMore && (
        <button type="button" className="secondary" disabled={busy} onClick={more}>
          {t.more}
        </button>
      )}
    </section>
  );
}
