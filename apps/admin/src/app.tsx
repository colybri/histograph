import { operations, type ViewerQuery } from '@histograph/contracts/panel';
import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { ask, authenticate } from './api.ts';
import { ApiKeys } from './api-keys.tsx';
import { BatchPage } from './batches.tsx';
import { Changes } from './changes.tsx';
import { CardFinder } from './entity-picker.tsx';
import { ErrorMessage, errorText, useAction } from './form.tsx';
import t from './i18n/es.json';
import { Members } from './members.tsx';
import { MergePage } from './merge.tsx';
import { ChangePassword, ChoosePassword } from './password.tsx';
import { RelationTypes } from './relation-types.tsx';
import { SignIn } from './sign-in.tsx';
import { readStart } from './start.ts';
import { TransferPage } from './transfer.tsx';
import { mayLeave } from './unsaved.ts';

/** It brings the map, which is most of the code. */
const ChangeEditor = lazy(() => import('./change-editor.tsx'));
const ImportPage = lazy(() =>
  import('./import-page.tsx').then(({ ImportPage }) => ({ default: ImportPage })),
);
const EntityCard = lazy(() => import('./entity-card.tsx'));

/** Under the changes, like the pages of each one. */
const FILE_PAGES = { fichero: true, lote: true, traspaso: true, union: true };

/** The page goes after the #, so the panel is a single file for whoever serves it. */
function usePage(): string {
  const read = () => location.hash.replace(/^#\/?/, '');
  const [page, setPage] = useState(read);
  useEffect(() => {
    const update = ({ oldURL }: HashChangeEvent) => {
      if (mayLeave()) setPage(read());
      else history.pushState(null, '', oldURL);
    };
    addEventListener('hashchange', update);
    return () => removeEventListener('hashchange', update);
  }, []);
  return page;
}

type Viewer = NonNullable<ViewerQuery['viewer']>;

export function App() {
  const page = usePage();
  const [viewer, setViewer] = useState<Viewer | null>();
  const [problem, setProblem] = useState('');
  const [notice, setNotice] = useState('');

  const refresh = useCallback(async () => {
    setProblem('');
    try {
      setViewer((await ask(operations.Viewer, {})).viewer);
    } catch (error) {
      setProblem(errorText(error));
    }
  }, []);
  useEffect(() => void refresh(), [refresh]);

  const token = page.match(/^clave\/([\w-]+)$/)?.[1];
  if (token) {
    const onDone = () => {
      setNotice(t.passwordChosen);
      setViewer(null);
      // Without the link in the history, which no longer works.
      location.replace('#/');
    };
    return <ChoosePassword key={token} token={token} onDone={onDone} />;
  }
  if (problem) {
    return (
      <main className="door">
        <h1>{t.title}</h1>
        <ErrorMessage>{problem}</ErrorMessage>
        <button type="button" onClick={refresh}>
          {t.retry}
        </button>
      </main>
    );
  }
  if (viewer === undefined) return <main className="door">{t.loading}</main>;
  if (!viewer) {
    const onDone = () => {
      setNotice('');
      refresh();
    };
    return <SignIn notice={notice} onDone={onDone} />;
  }
  return <Panel page={page} viewer={viewer} refresh={refresh} />;
}

interface PanelProps {
  page: string;
  viewer: Viewer;
  refresh: () => void;
}
function Panel({ page, viewer, refresh }: PanelProps) {
  const { busy, error, run } = useAction();
  const pages = {
    '': t.home,
    cambios: t.changes,
    ...(viewer.role === 'ADMIN' && {
      personas: t.members,
      relaciones: t.relationTypes,
      claves: t.apiKeys,
    }),
    contrasena: t.account,
  };
  const [path = '', query] = page.split('?');
  const [section = '', detail, id = ''] = path.split('/');
  const current = section in pages ? section : '';
  const start = readStart(query);
  const canEdit = viewer.role !== 'READER';
  const isChange = detail && !(detail in FILE_PAGES);
  const editing = current === 'cambios' && isChange;
  const isWide = editing || (current === 'cambios' && detail === 'fichero');
  return (
    <>
      <header>
        <strong>Histograph</strong>
        <nav aria-label={t.sections}>
          {Object.entries(pages).map(([path, name]) => (
            <a key={path} href={`#/${path}`} aria-current={path === current ? 'page' : undefined}>
              {name}
            </a>
          ))}
        </nav>
        <button
          type="button"
          className="secondary"
          disabled={busy}
          onClick={() =>
            mayLeave() &&
            run(async () => {
              await authenticate('sign-out');
              refresh();
            })
          }
        >
          {t.signOut}
        </button>
      </header>
      <main className={isWide ? 'wide' : undefined}>
        <ErrorMessage>{error}</ErrorMessage>
        {current === 'cambios' && !detail && <Changes canCreate={canEdit} />}
        {editing && (
          <Suspense fallback={<p>{t.loading}</p>}>
            <ChangeEditor key={page} page={detail} start={start} />
          </Suspense>
        )}
        {current === 'cambios' && detail === 'fichero' && (
          <Suspense fallback={<p>{t.loading}</p>}>
            <ImportPage />
          </Suspense>
        )}
        {current === 'cambios' && detail === 'traspaso' && <TransferPage start={start} />}
        {current === 'cambios' && detail === 'union' && <MergePage start={start} />}
        {current === 'cambios' && detail === 'lote' && <BatchPage key={id} id={id} />}
        {current === 'personas' && <Members viewerId={viewer.id} onChange={refresh} />}
        {current === 'relaciones' && <RelationTypes />}
        {current === 'claves' && <ApiKeys />}
        {current === 'contrasena' && <ChangePassword email={viewer.email} />}
        {section === 'ficha' && detail && (
          <Suspense fallback={<p>{t.loading}</p>}>
            <EntityCard key={detail} slug={detail} canEdit={canEdit} />
          </Suspense>
        )}
        {current === '' && section !== 'ficha' && (
          <>
            <h1>
              {t.greeting} {viewer.name}
            </h1>
            <p>
              {t.yourRole} <strong>{t.roles[viewer.role].name}</strong>. {t.roles[viewer.role].can}
            </p>
            <CardFinder />
          </>
        )}
      </main>
    </>
  );
}
