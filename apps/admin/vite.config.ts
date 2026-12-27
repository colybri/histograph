import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The panel calls the API on its own origin, so there is no CORS to configure.
const proxy = { '/graphql': process.env.API_URL ?? 'http://127.0.0.1:3000' };

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, strictPort: true, proxy },
  preview: { port: 5173, strictPort: true, proxy },
});
