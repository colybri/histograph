import type { QueryHash } from '@histograph/contracts';

/** Asks for a query that the API knows, at an address that a CDN can keep. */
export async function ask<Result, Variables>(
  apiUrl: string,
  query: QueryHash<Result, Variables>,
  variables: Variables,
  signal: AbortSignal,
): Promise<Result> {
  const address = `${apiUrl}/graphql/queries/${query}?variables=${encodeURIComponent(JSON.stringify(variables))}`;
  const response = await fetch(address, { signal });
  if (!response.ok) throw new Error(`The API answered ${response.status}`);
  return ((await response.json()) as { data: Result }).data;
}
