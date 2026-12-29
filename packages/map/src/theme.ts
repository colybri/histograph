import '@fontsource-variable/hanken-grotesk/wght.css';
import '@fontsource-variable/newsreader/wght.css';
import '@fontsource-variable/public-sans/wght.css';
import './theme.css';
import { useSyncExternalStore } from 'react';

export type Theme = 'light' | 'dark';

/** The page chooses it, in the html element, before it draws anything. */
export const readTheme = (): Theme =>
  document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';

function subscribe(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributeFilter: ['data-theme'] });
  return () => observer.disconnect();
}

export const useTheme = (): Theme => useSyncExternalStore(subscribe, readTheme, () => 'light');

/** The one chosen before, or the one of the system. For the pages without a script of their own. */
export function applyTheme(): void {
  let theme: string | null = null;
  try {
    theme = localStorage.getItem('theme');
  } catch {
    // Without permission to read it, the one of the system.
  }
  const isDark = matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.dataset.theme = theme ?? (isDark ? 'dark' : 'light');
}

export function chooseTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem('theme', theme);
  } catch {
    // Without permission to keep it, it lasts until the page closes.
  }
}
