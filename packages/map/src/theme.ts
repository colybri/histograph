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
