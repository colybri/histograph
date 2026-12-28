import { useEffect } from 'react';
import t from './i18n/es.json';

/** Whether the page on the screen has something that nobody has saved. Only one is open at once. */
let unsaved = false;

/** Asks whoever would lose what they have not saved. True if there is nothing to lose. */
export function mayLeave(): boolean {
  if (unsaved && !confirm(t.leaveUnsaved)) return false;
  unsaved = false;
  return true;
}

/** Goes to another page of the panel once everything is saved, without asking. */
export function leaveSaved(hash: string) {
  unsaved = false;
  location.hash = hash;
}

/** While there is something without saving, leaving the page asks first. */
export function useUnsaved(isUnsaved: boolean) {
  useEffect(() => {
    unsaved = isUnsaved;
    if (!isUnsaved) return;
    // The browser asks with words of its own when the tab closes or loads again.
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener('beforeunload', warn);
    return () => {
      unsaved = false;
      removeEventListener('beforeunload', warn);
    };
  }, [isUnsaved]);
}
