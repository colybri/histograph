import { type FindEntitiesQuery, operations } from '@histograph/contracts/panel';
import { useEffect, useState } from 'react';
import { ask } from './api.ts';
import { errorText } from './form.tsx';
import t from './i18n/es.json';
import { formatYear } from './years.ts';

/** What the picker says of the ones whose name is not enough. */
const MARKS: Partial<Record<EntityKind, string>> = {
  REGION: t.ofRegion,
  CITY: t.ofCity,
  SITE: t.ofSite,
};

/** A state or a city of the map. */
export interface Entity {
  slug: string;
  name: string;
  /** When it is on the map, if the panel knows it. */
  firstYear?: number | null;
  lastYear?: number | null;
}
type Found = FindEntitiesQuery['search'];
export type EntityKind = Found[number]['kind'];

/** What someone types before stopping for a moment is not worth a request. */
const PAUSE_MS = 250;

interface Props {
  /** Without them, any of them. */
  kinds?: readonly EntityKind[];
  label: string;
  hint?: string;
  entity: Entity | null;
  onChoose: (entity: Entity & { kind: EntityKind }) => void;
}
export function EntityPicker({ kinds, label, hint, entity, onChoose }: Props) {
  const [text, setText] = useState('');
  const [found, setFound] = useState<Found>();
  const [error, setError] = useState('');
  const query = text.trim();
  /** As a text, because the list is another one each time. */
  const wanted = kinds?.join();

  useEffect(() => {
    setError('');
    if (query.length < 2) return setFound(undefined);
    const controller = new AbortController();
    const timer = setTimeout(() => {
      ask(operations.FindEntities, { text: query }, controller.signal).then(
        ({ search }) => setFound(search.filter((one) => !wanted || wanted.includes(one.kind))),
        (problem) => {
          if (!controller.signal.aborted) setError(errorText(problem));
        },
      );
    }, PAUSE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, wanted]);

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
          {found.map(({ slug, name, kind, firstYear, lastYear }) => (
            <li key={slug}>
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  onChoose({ slug, name, kind, firstYear, lastYear });
                  setText('');
                }}
              >
                {name} {kinds?.length !== 1 && MARKS[kind] && `(${MARKS[kind]}) `}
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

/** Opens the card of whatever someone looks for. */
export const CardFinder = () => (
  <div className="form">
    <EntityPicker
      label={t.findCard}
      hint={t.findCardHint}
      entity={null}
      onChoose={({ slug }) => {
        location.hash = `#/ficha/${slug}`;
      }}
    />
  </div>
);
