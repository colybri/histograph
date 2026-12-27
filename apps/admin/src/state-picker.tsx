import { type FindStatesQuery, operations } from '@histograph/contracts/panel';
import { useEffect, useState } from 'react';
import { ask } from './api.ts';
import { errorText } from './form.tsx';
import t from './i18n/es.json';
import { formatYear } from './years.ts';

export interface State {
  slug: string;
  name: string;
}
type Found = FindStatesQuery['search'];

/** What someone types before stopping for a moment is not worth a request. */
const PAUSE_MS = 250;

export function StatePicker({
  state,
  onChoose,
}: {
  state: State | null;
  onChoose: (state: State) => void;
}) {
  const [text, setText] = useState('');
  const [found, setFound] = useState<Found>();
  const [error, setError] = useState('');
  const query = text.trim();

  useEffect(() => {
    setError('');
    if (query.length < 2) return setFound(undefined);
    const controller = new AbortController();
    const timer = setTimeout(() => {
      ask(operations.FindStates, { text: query }, controller.signal).then(
        ({ search }) => setFound(search.filter(({ kind }) => kind === 'POLITY')),
        (problem) => {
          if (!controller.signal.aborted) setError(errorText(problem));
        },
      );
    }, PAUSE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  return (
    <div className="field">
      <label>
        {t.findState}
        <input
          type="search"
          autoComplete="off"
          maxLength={100}
          value={text}
          onChange={({ target }) => setText(target.value)}
        />
      </label>
      <small>{t.orPress}</small>
      <p role="status">
        {error || (found?.length === 0 && t.noStates)}
        {state && (
          <>
            {t.chosen} <strong>{state.name}</strong>.
          </>
        )}
      </p>
      {found && found.length > 0 && (
        <ul className="found">
          {found.map(({ slug, name, firstYear, lastYear }) => (
            <li key={slug}>
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  onChoose({ slug, name });
                  setText('');
                }}
              >
                {name}
                {firstYear !== null && lastYear !== null && (
                  <small>
                    {formatYear(firstYear)} – {formatYear(lastYear)}
                  </small>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
