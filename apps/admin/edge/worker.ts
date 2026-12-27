interface Env {
  API_URL: string;
}

/**
 * Runs in Cloudflare and passes /graphql, /auth and /batches on to the API. The panel then calls its own
 * origin, as it does in development. Cloudflare serves the static files itself, and
 * only sends other requests here when no file matches.
 */
export default {
  async fetch(request: Request, { API_URL }: Env): Promise<Response> {
    const { pathname, search } = new URL(request.url);
    if (!/^\/(graphql|auth|batches)(\/|$)/.test(pathname))
      return new Response('Not found', { status: 404 });
    return fetch(new Request(new URL(pathname + search, API_URL), request));
  },
};
