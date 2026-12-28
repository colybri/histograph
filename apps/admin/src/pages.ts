import { useEffect, useRef, useState } from 'react';
import { useAction } from './form.tsx';

/** The most that the API gives at once. */
const MAX_PAGE = 200;

/**
 * A list that comes in pages. It asks for one more than it shows, which tells if there are more.
 * To begin again with other filters, give its component another key.
 */
export function usePages<Item>(
  size: number,
  read: (first: number, skip: number) => Promise<Item[]>,
) {
  const [list, setList] = useState<Item[]>();
  const [hasMore, setHasMore] = useState(false);
  const { busy, error, run } = useAction();
  /** How many it shows. Not a state, because whoever refreshes can come from an earlier render. */
  const shown = useRef(size);

  const load = async () => {
    const wanted = shown.current;
    const items: Item[] = [];
    while (items.length <= wanted) {
      const first = Math.min(wanted + 1 - items.length, MAX_PAGE);
      const page = await read(first, items.length);
      items.push(...page);
      if (page.length < first) break;
    }
    // An answer that comes late does not cut a list that has grown meanwhile.
    if (wanted !== shown.current) return;
    setHasMore(items.length > wanted);
    setList(items.slice(0, wanted));
  };
  useEffect(() => void run(load), []);

  return {
    list,
    error,
    busy,
    hasMore,
    more: () => {
      shown.current += size;
      run(load);
    },
    /** Again the ones on the screen. */
    refresh: load,
  };
}
