import { operations } from '@histograph/contracts/panel';
import { useEffect, useState } from 'react';
import { ask } from './api.ts';
import { Batches } from './batches.tsx';
import { type Change, ChangeTable } from './change-table.tsx';
import { ErrorMessage, useAction } from './form.tsx';
import t from './i18n/es.json';

export function Changes({ canCreate }: { canCreate: boolean }) {
  const [changes, setChanges] = useState<Change[]>();
  const { error, run } = useAction();
  const load = async () =>
    setChanges(
      (await ask(operations.Changes, { first: 100, skip: 0, batch: null })).proposedChanges,
    );
  // Only when the page opens.
  useEffect(() => void run(load), []);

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
          <a className="button secondary" href="#/cambios/fichero">
            {t.upload}
          </a>
        </nav>
      )}
      <ErrorMessage>{error}</ErrorMessage>
      <Batches />
      {!changes && !error && <p>{t.loading}</p>}
      {changes?.length === 0 && <p>{t.noChanges}</p>}
      {changes && changes.length > 0 && <ChangeTable changes={changes} onChange={load} />}
    </>
  );
}
