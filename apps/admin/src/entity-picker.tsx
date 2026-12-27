import { type FindEntitiesQuery, operations } from '@histograph/contracts/panel';
import { useEffect, useState } from 'react';
import { ask } from './api.ts';
import { errorText } from './form.tsx';
import t from './i18n/es.json';
import { formatYear } from './years.ts';

/** A state or a city of the map. */
export interface Entity {
  slug: string;
  name: string;
}
type Found = FindEntitiesQuery['search'];
export type EntityKind = Found[number]['kind'];

/** What someone types before stopping for a moment is not worth a request. */
const PAUSE_MS = 250;

interface Props {
  /** Without it, any of them. */
  kind?: EntityKind;
  label: string;
  hint?: string;
  entity: Entity | null;
  onChoose: (entity: Entity) => void;
}
export function EntityPicker({ kind, label, hint, entity, onChoose }: Props) {
  const [text, setText] = useState('');
  const [found, setFound] = useState<Found>();
  const [error, setError] = useState('');
  const query = text.trim();

  useEffect(() => {
    setError('');
    if (query.length < 2) return setFound(undefined);
    const controller = new AbortController();
    const timer = setTimeout(() => {
      ask(operations.FindEntities, { text: query }, controller.signal).then(
        ({ search }) => setFound(search.filter((one) => !kind || one.kind === kind)),
        (problem) => {
          if (!controller.signal.aborted) setError(errorText(problem));
        },
      );
    }, PAUSE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, kind]);

  return (
    <div className="field">
      <label>
        {label}
        <input
          type="search"
          autoComplete="off"
          maxLength={100}
          value={text}
          onChange={({ target }) => setText(target.value)}
        />
      </label>
      {hint && <small>{hint}</small>}
      <p role="status">
        {error || (found?.length === 0 && t.nothingFound)}
        {entity && (
          <>
            {t.chosen} <strong>{entity.name}</strong>, <code>{entity.slug}</code>.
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
