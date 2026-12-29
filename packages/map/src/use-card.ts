import type { QueryHash } from '@histograph/contracts';
import { useEffect, useRef, useState } from 'react';
import { ask } from './api.ts';

/** The answer for some variables, or how the request is going. */
export function useCard<Result, Variables>(
  apiUrl: string,
  query: QueryHash<Result, Variables>,
  variables: Variables,
): Result | 'loading' | 'failed' {
  const key = JSON.stringify(variables);
  const [answer, setAnswer] = useState<{ key: string; result: Result | 'failed' }>();

  useEffect(() => {
    const controller = new AbortController();
    ask(apiUrl, query, JSON.parse(key) as Variables, controller.signal).then(
      (result) => setAnswer({ key, result }),
      (error) => {
        if (controller.signal.aborted) return;
        console.error(error);
        setAnswer({ key, result: 'failed' });
      },
    );
    return () => controller.abort();
  }, [apiUrl, query, key]);

  return answer?.key === key ? answer.result : 'loading';
}

/**
 * The same for what is asked again and again, as in an evolution. It stays as it was until the
 * next answer, and asks for one thing at a time: the years in between are not asked for.
 */
export function useLatest<Result, Variables>(
  apiUrl: string,
  query: QueryHash<Result, Variables>,
  variables: Variables,
): Result | undefined {
  const key = JSON.stringify(variables);
  const wanted = useRef(key);
  const [answer, setAnswer] = useState<Result>();
  const next = useRef<() => void>(undefined);

  useEffect(() => {
    const controller = new AbortController();
    let asked: string | undefined;
    let isBusy = false;
    const run = async () => {
      if (isBusy || asked === wanted.current) return;
      isBusy = true;
      asked = wanted.current;
      const result = await ask(
        apiUrl,
        query,
        JSON.parse(asked) as Variables,
        controller.signal,
      ).catch((error) => {
        if (!controller.signal.aborted) console.error(error);
        return undefined;
      });
      if (controller.signal.aborted) return;
      isBusy = false;
      setAnswer(result);
      void run();
    };
    next.current = run;
    void run();
    return () => controller.abort();
  }, [apiUrl, query]);
  useEffect(() => {
    wanted.current = key;
    next.current?.();
  }, [key]);

  return answer;
}
