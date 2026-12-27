import { afterEach, expect, it, vi } from 'vitest';
import worker from '../edge/worker.ts';

afterEach(() => vi.unstubAllGlobals());

it.each(['graphql', 'auth/sign-out', 'batches'])(
  'passes /%s on to the API unchanged',
  async (path) => {
    const upstream = vi.fn(async (_request: Request) => new Response('answer', { status: 202 }));
    vi.stubGlobal('fetch', upstream);

    const response = await worker.fetch(
      new Request(`https://admin.example.org/${path}?a=1`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: 'session=1' },
        body: '{"query":"{ version }"}',
      }),
      { API_URL: 'https://api.example.org' },
    );

    expect(response.status).toBe(202);
    const sent = upstream.mock.calls[0]?.[0] as Request;
    expect(sent.url).toBe(`https://api.example.org/${path}?a=1`);
    expect(sent.method).toBe('POST');
    expect(sent.headers.get('cookie')).toBe('session=1');
    expect(await sent.text()).toBe('{"query":"{ version }"}');
  },
);

it('does not open the rest of the API', async () => {
  const upstream = vi.fn();
  vi.stubGlobal('fetch', upstream);
  const request = new Request('https://admin.example.org/readyz');
  const response = await worker.fetch(request, { API_URL: 'https://api.example.org' });
  expect(response.status).toBe(404);
  expect(upstream).not.toHaveBeenCalled();
});
