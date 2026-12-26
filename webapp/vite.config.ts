import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
// @ts-expect-error Plain JavaScript module without type declarations.
import { landing } from './tools/landing.mjs';

/** Subpath for the Bay Area map. Update both SERVER BASE and Vercel's cache rules in server/server.py
 * and vercel.json; test_cloud.py will verify. */
const BASE = '/sf-bay-area/';

export default defineConfig({
  base: BASE,
  plugins: [react(), tailwindcss(), landing(BASE)],
  build: { outDir: `dist${BASE}`, target: 'es2022', chunkSizeWarningLimit: 1200, assetsInlineLimit: 0 },
  // Develop: run python3 webapp/server/server.py --no-open --dev-port 5173
  server: { host: '127.0.0.1', port: 5173, strictPort: true, proxy: { '/api': 'http://127.0.0.1:8765' } },
  test: { env: { BASE_URL: BASE }, include: ['src/**/*.test.ts'], css: true },
});
