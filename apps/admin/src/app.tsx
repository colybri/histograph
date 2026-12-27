import { operations, type ViewerQuery } from '@histograph/contracts/panel';
import { useCallback, useEffect, useState } from 'react';
import { ask, authenticate } from './api.ts';
import { ErrorMessage, errorText, useAction } from './form.tsx';
import t from './i18n/es.json';
import { Members } from './members.tsx';
import { ChangePassword, ChoosePassword } from './password.tsx';
import { SignIn } from './sign-in.tsx';

/** The page goes after the #, so the panel is a single file for whoever serves it. */
function usePage(): string {
  const read = () => location.hash.replace(/^#\/?/, '');
  const [page, setPage] = useState(read);
  useEffect(() => {
    const update = () => setPage(read());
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
    ...(viewer.role === 'ADMIN' && { personas: t.members }),
    contrasena: t.account,
  };
  const current = page in pages ? page : '';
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
            run(async () => {
              await authenticate('sign-out');
              refresh();
            })
          }
        >
          {t.signOut}
        </button>
      </header>
      <main>
        <ErrorMessage>{error}</ErrorMessage>
        {current === 'personas' && <Members viewerId={viewer.id} onChange={refresh} />}
        {current === 'contrasena' && <ChangePassword email={viewer.email} />}
        {current === '' && (
          <>
            <h1>
              {t.greeting} {viewer.name}
            </h1>
            <p>
              {t.yourRole} <strong>{t.roles[viewer.role].name}</strong>. {t.roles[viewer.role].can}
            </p>
            <p>{t.comingSoon}</p>
          </>
        )}
      </main>
    </>
  );
}
