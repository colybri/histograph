import { defineConfig } from 'astro/config';

export default defineConfig({
  devToolbar: { enabled: false },
  // `make test` reaches the site from another container, by its service name.
  server: { port: 4321, allowedHosts: ['web'] },
});
