import { type ChangesQuery, operations } from '@histograph/contracts/panel';
import { useEffect, useState } from 'react';
import { ask } from './api.ts';
import { ErrorMessage, useAction } from './form.tsx';
import t from './i18n/es.json';
import { formatYear } from './years.ts';

const date = new Intl.DateTimeFormat('es', { dateStyle: 'medium', timeStyle: 'short' });

export function Changes({ canCreate }: { canCreate: boolean }) {
  const [changes, setChanges] = useState<ChangesQuery['changes']>();
  /** The one that waits for a second press before it is deleted. */
  const [doomed, setDoomed] = useState('');
  const { busy, error, run } = useAction();
  const load = async () => setChanges((await ask(operations.Changes, {})).changes);
  // Only when the page opens.
  useEffect(() => void run(load), []);

  return (
    <>
      <h1>{t.changes}</h1>
      <p>{t.changesHint}</p>
      {canCreate && (
        <p>
          <a className="button" href="#/cambios/nuevo">
            {t.newChange}
          </a>
        </p>
      )}
      <ErrorMessage>{error}</ErrorMessage>
      {!changes && !error && <p>{t.loading}</p>}
      {changes?.length === 0 && <p>{t.noChanges}</p>}
      {changes && changes.length > 0 && (
        <table>
          <thead>
            <tr>
              <th scope="col">{t.state}</th>
              <th scope="col">{t.years}</th>
              <th scope="col">{t.author}</th>
              <th scope="col">{t.status}</th>
              <th scope="col">{t.actions}</th>
            </tr>
          </thead>
          <tbody>
            {changes.map(({ id, name, slug, from, to, author, updatedAt, status, editable }) => (
              <tr key={id}>
                <th scope="row">
                  {name}
                  {!slug && <small>{t.newOne}</small>}
                </th>
                <td>
                  {formatYear(from)} – {formatYear(to)}
                </td>
                <td>
                  {author}
                  <small>{date.format(new Date(updatedAt))}</small>
                </td>
                <td>{t.statuses[status]}</td>
                <td className="actions">
                  <a
                    className="button secondary"
                    href={`#/cambios/${id}`}
                    aria-label={`${editable ? t.edit : t.see}: ${name}`}
                  >
                    {editable ? t.edit : t.see}
                  </a>
                  {editable && (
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
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
