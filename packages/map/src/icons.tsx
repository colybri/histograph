import type { Layer } from './address.ts';
import { ROUTE_PATHS } from './route-icons.ts';

export const PATHS = {
  play: 'M7 4.5v15l12-7.5z',
  pause: 'M8 5v14M16 5v14',
  previous: 'M18 5l-9 7 9 7zM6 5v14',
  next: 'M6 5l9 7-9 7zM18 5v14',
  back: 'M15 5l-7 7 7 7',
  forward: 'M9 5l7 7-7 7',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5M12 7.5h.01',
  layers: 'M12 3l9 5-9 5-9-5zM3 12.5l9 5 9-5M3 16.5l9 5 9-5',
  states: 'M3 6l6-2.5 6 2.5 6-2.5V18l-6 2.5-6-2.5-6 2.5zM9 3.5l1 5-2 4 1 5.5M15 6l-1 5 2 4-1 5.5',
  routes:
    'M5 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM19 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM7 18h7a3.5 3.5 0 0 0 0-7h-4a3 3 0 0 1 0-5h7',
  history: 'M4 4l12 12M20 4L8 16M14 18l4-4M10 18l-4-4M17 17l3 3M7 17l-3 3',
} as const;

export const TARGET = 'M12 19a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM12 2v5M12 17v5M2 12h5M17 12h5';
export const CLOSE = 'M6 6l12 12M18 6L6 18';

export const LAYER_PATHS: Record<Layer, string> = {
  cities: 'M4 20V9l5-3v14M9 20h11V4l-6 2v14M12 10h.01M17 9h.01M17 13h.01M6.5 12h.01M6.5 16h.01',
  // An amphora.
  sites:
    'M9 3h6M10 3v3c-3 1.5-4 4-4 7 0 4 3 5.5 4 8h4c1-2.5 4-4 4-8 0-3-1-5.5-4-7V3M9.5 6.3C6 5 4.5 8 6.3 10.5M14.5 6.3C18 5 19.5 8 17.7 10.5',
  disputes: 'M4 4h16v16H4zM4 12l8-8M4 20L20 4M12 20l8-8',
  toponyms: 'M5 6V4h14v2M12 4v16M9 20h6',
  ethnonyms:
    'M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM2 20c0-4 2.5-6 6-6s6 2 6 6M16 5.5a3 3 0 0 1 0 5.5M17 14c3 .5 5 2.5 5 6',
  rivers: ROUTE_PATHS.river,
  'routes-trade': ROUTE_PATHS.trade,
  'routes-military': ROUTE_PATHS.military,
  'routes-exploration': ROUTE_PATHS.exploration,
  'routes-migration': ROUTE_PATHS.migration,
  'routes-cultural': ROUTE_PATHS.cultural,
  'routes-road': ROUTE_PATHS.road,
  events: PATHS.history,
  relief: 'M2 19l7-12 4 7 2-3 7 8zM7.5 9.5l1.5 2 1.7-1.5',
};

export function Icon({ path, filled = false }: { path: string; filled?: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={path} />
    </svg>
  );
}

/** A button that is only a drawing, and says its name when someone points at it. */
export function IconButton({
  icon,
  label,
  above = false,
  className = '',
  ...rest
}: {
  icon: keyof typeof PATHS | Layer;
  label: string;
  /** Where its name goes: on its left, or above it. */
  above?: boolean;
} & Omit<React.ComponentProps<'button'>, 'children'>) {
  const path = icon in PATHS ? PATHS[icon as keyof typeof PATHS] : LAYER_PATHS[icon as Layer];
  return (
    <button type="button" className={`atlas-icon ${className}`} aria-label={label} {...rest}>
      <Icon path={path} filled={icon === 'play'} />
      <span className={`atlas-tip ${above ? 'atlas-tip-above' : ''}`} aria-hidden="true">
        {label}
      </span>
    </button>
  );
}
