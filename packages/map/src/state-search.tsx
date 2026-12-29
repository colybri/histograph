import { queries, type SearchQuery } from '@histograph/contracts';
import { type ReactNode, useEffect, useId, useState } from 'react';
import { ask } from './api.ts';
import { formatPeriod, t } from './text.ts';

export type Found = SearchQuery['search'][number];

/** What someone types before stopping for a moment is not worth a request. */
const PAUSE_MS = 250;

function typed(id: string) {
  if (typeof document === 'undefined') return '';
  const box = document.getElementById(id);
  return box instanceof HTMLInputElement ? box.value : '';
}

export function StateSearch({
  brand,
  apiUrl,
  onChoose,
}: {
  brand: ReactNode;
  apiUrl: string;
  onChoose: (state: Found) => void;
}) {
  const id = useId();
  // What someone typed before the page came to life is already in the box, and would be lost.
  const [text, setText] = useState(() => typed(id));
  const [found, setFound] = useState<Found[] | 'searching' | 'failed'>();
  const query = text.trim();

  useEffect(() => {
    if (query.length < 2) return setFound(undefined);
    const controller = new AbortController();
    setFound((current) => (Array.isArray(current) ? current : 'searching'));
    const timer = setTimeout(() => {
      ask(apiUrl, queries.Search, { text: query }, controller.signal).then(
        ({ search }) => setFound(search),
        (error) => {
          if (controller.signal.aborted) return;
          console.error(error);
          setFound('failed');
        },
      );
    }, PAUSE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [apiUrl, query]);

  const choose = (state: Found | undefined) => {
    if (!state) return;
    setText('');
    onChoose(state);
  };

  return (
    <search className="atlas-panel atlas-search">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (Array.isArray(found)) choose(found[0]);
        }}
      >
        <div className="atlas-brand">{brand}</div>
        <label className="atlas-hidden" htmlFor={id}>
          {t.search}
        </label>
        <input
          id={id}
          type="search"
          placeholder={t.searchHint}
          autoComplete="off"
          maxLength={100}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      </form>
      <p role="status" className={Array.isArray(found) && found.length ? 'atlas-hidden' : ''}>
        {found === 'searching' && t.searching}
        {found === 'failed' && t.searchFailed}
        {Array.isArray(found) && (found.length ? `${t.results}: ${found.length}` : t.noResults)}
      </p>
      {Array.isArray(found) && found.length > 0 && (
        <ul>
          {found.map((state) => (
            <li key={state.slug}>
              <button type="button" onClick={() => choose(state)}>
                {state.name} {state.kind === 'CITY' && `(${t.city.toLowerCase()}) `}
                {state.kind === 'SITE' && `(${t.site.toLowerCase()}) `}
                {state.kind === 'REGION' && `(${t.region.toLowerCase()}) `}
                {state.firstYear !== null && state.lastYear !== null && (
                  <small>{formatPeriod(state.firstYear, state.lastYear)}</small>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </search>
  );
}
