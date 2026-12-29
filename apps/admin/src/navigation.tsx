import { Icon } from '@histograph/map/icons';
import { chooseTheme, useTheme } from '@histograph/map/theme';
import t from './i18n/es.json';

const PATHS: Record<string, string> = {
  '': 'M4 11l8-7 8 7v9h-5v-6H9v6H4z',
  cambios: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
  personas:
    'M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM2 20c0-4 2.5-6 6-6s6 2 6 6M16 5.5a3 3 0 0 1 0 5.5M17 14c3 .5 5 2.5 5 6',
  relaciones:
    'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1',
  rutas:
    'M5 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM19 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM7 18h7a3.5 3.5 0 0 0 0-7h-4a3 3 0 0 1 0-5h7',
  claves: 'M8 19a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM11 12l8-8M16 7l3 3M13.5 9.5l2 2',
  contrasena: 'M5 11h14v9H5zM8 11V8a4 4 0 0 1 8 0v3M12 15v2',
};
const LEAVE = 'M14 4h5v16h-5M4 12h11M11 8l4 4-4 4';
const MOON = 'M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z';
const SUN =
  'M12 16.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zM12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M5 5l1.7 1.7M17.3 17.3L19 19M19 5l-1.7 1.7M6.7 17.3L5 19';

/** On the left of the page, or over it if it is narrow. */
export function Navigation({
  pages,
  current,
  busy,
  onLeave,
}: {
  /** The name of each one, by its address. */
  pages: Record<string, string>;
  current: string | undefined;
  busy: boolean;
  onLeave: () => void;
}) {
  return (
    <header>
      <Logo />
      <nav aria-label={t.sections}>
        {Object.entries(pages).map(([path, name]) => (
          <a key={path} href={`#/${path}`} aria-current={path === current ? 'page' : undefined}>
            <Icon path={PATHS[path] ?? ''} />
            {name}
          </a>
        ))}
      </nav>
      <ThemeButton />
      <button type="button" className="plain" disabled={busy} onClick={onLeave}>
        <Icon path={LEAVE} />
        {t.signOut}
      </button>
    </header>
  );
}

export function ThemeButton() {
  const isDark = useTheme() === 'dark';
  const label = isDark ? t.toLight : t.toDark;
  return (
    <button
      type="button"
      className="plain"
      aria-label={label}
      title={label}
      onClick={() => chooseTheme(isDark ? 'light' : 'dark')}
    >
      <Icon path={isDark ? SUN : MOON} />
    </button>
  );
}

/** The same drawing as in the site: an H made of nodes and links. */
export const Logo = () => (
  <strong className="logo">
    <svg viewBox="8 2 80 92" width="28" height="32" aria-hidden="true">
      <path
        d="M24 16v64M72 16v64M24 54L48 42L72 46"
        fill="none"
        stroke="currentColor"
        strokeWidth="8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {[
        [24, 16],
        [72, 16],
        [24, 80],
        [72, 80],
        [24, 54],
        [72, 46],
      ].map(([x, y]) => (
        <circle key={`${x} ${y}`} cx={x} cy={y} r="9.5" fill="currentColor" />
      ))}
      <circle cx="48" cy="42" r="11" fill="var(--accent)" />
    </svg>
    <span>Histograph</span>
  </strong>
);
