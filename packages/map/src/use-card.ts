import type { QueryHash } from '@histograph/contracts';
import { useEffect, useState } from 'react';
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
