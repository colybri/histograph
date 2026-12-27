import { type ChangesQuery, operations } from '@histograph/contracts/panel';
import { useEffect, useState } from 'react';
import { ask } from './api.ts';
import { ErrorMessage, useAction } from './form.tsx';
import t from './i18n/es.json';
import { statusNote } from './review.tsx';
import { formatDate, formatYear } from './years.ts';

/** While the map is on its way to what the list says. */
const REFRESH_MS = 5000;

type Change = ChangesQuery['proposedChanges'][number];

function describe(change: Change): string {
  if (change.__typename === 'RelationChange') {
    const relation = `${t.relationTypes[change.type]} ${change.objectName}`;
    return change.holds ? relation : `${t.notHeld}: ${relation}`;
  }
  const [kind = '', fresh = ''] = t.changeKinds[change.__typename];
  return change.slug ? kind : fresh;
}

export function Changes({ canCreate }: { canCreate: boolean }) {
  const [changes, setChanges] = useState<ChangesQuery['proposedChanges']>();
  /** The one that waits for a second press before it is deleted. */
  const [doomed, setDoomed] = useState('');
  const { busy, error, run } = useAction();
  const load = async () => setChanges((await ask(operations.Changes, {})).proposedChanges);
  // Only when the page opens.
  useEffect(() => void run(load), []);
  const updating = changes?.some((change) => change.updating);
  useEffect(() => {
    if (!updating) return;
    // The next one will tell if this one fails.
    const timer = setInterval(() => load().catch(() => {}), REFRESH_MS);
    return () => clearInterval(timer);
  }, [updating]);

  return (
    <>
      <h1>{t.changes}</h1>
      <p>{t.changesHint}</p>
      {canCreate && (
        <nav className="actions" aria-label={t.newChange}>
          {Object.entries(t.newChanges).map(([path, name]) => (
            <a key={path} className="button" href={`#/cambios/${path}`}>
              {name}
            </a>
          ))}
        </nav>
      )}
      <ErrorMessage>{error}</ErrorMessage>
      {!changes && !error && <p>{t.loading}</p>}
      {changes?.length === 0 && <p>{t.noChanges}</p>}
      {changes && changes.length > 0 && (
        <table>
          <thead>
            <tr>
              <th scope="col">{t.what}</th>
              <th scope="col">{t.years}</th>
              <th scope="col">{t.author}</th>
              <th scope="col">{t.status}</th>
              <th scope="col">{t.actions}</th>
            </tr>
          </thead>
          <tbody>
            {changes.map((change) => {
              const { id, name, from, to, author, apiKey, updatedAt, status, editable, deletable } =
                change;
              return (
                <tr key={id}>
                  <th scope="row">
                    {name}
                    <small>{describe(change)}</small>
                  </th>
                  <td>
                    {formatYear(from)} – {formatYear(to)}
                  </td>
                  <td>
                    {author}
                    {apiKey && (
                      <small>
                        {t.withKey} {apiKey}
                      </small>
                    )}
                    <small>{formatDate(updatedAt)}</small>
                  </td>
                  <td>
                    {t.statuses[status]}
                    <small>{statusNote(change)}</small>
                  </td>
                  <td className="actions">
                    <a
                      className="button secondary"
                      href={`#/cambios/${id}`}
                      aria-label={`${editable ? t.edit : t.see}: ${name}`}
                    >
                      {editable ? t.edit : t.see}
                    </a>
                    {deletable && (
                      <button
                        type="button"
                        className="secondary"
                        aria-label={`${doomed === id ? t.reallyDelete : t.delete}: ${name}`}
                        disabled={busy}
                        onBlur={() => setDoomed('')}
                        onClick={() => {
                          if (doomed !== id) return setDoomed(id);
                          run(async () => {
                            await ask(operations.DeleteChange, { id });
                            await load();
                          });
                        }}
                      >
                        {doomed === id ? t.reallyDelete : t.delete}
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </>
  );
}
