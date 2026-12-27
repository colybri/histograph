/** Clients generated from the published schema replace this with the first real query. */
export async function fetchVersion(signal: AbortSignal): Promise<string> {
  const response = await fetch('/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query: '{ version }' }),
    signal,
  });
  if (!response.ok) throw new Error(`The API answered ${response.status}`);
  const { data } = (await response.json()) as { data: { version: string } };
  return data.version;
}
