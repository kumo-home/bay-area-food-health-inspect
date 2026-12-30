import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import { recentPath } from './src/lib/version';
import { DEFAULT, REGIONS } from './src/regions/list';
// @ts-expect-error Plain JavaScript module without type declarations.
import { landing } from './tools/landing.mjs';
// @ts-expect-error Plain JavaScript module without type declarations.
import { asked, fileOf, hosted } from './tools/region.mjs';

/** Which map to build or serve: REGION=bay npm run build */
const name: string = asked || DEFAULT;
if (!Object.hasOwn(REGIONS, name)) throw new Error(`REGION must be one of: ${Object.keys(REGIONS).join(', ')}`);
const { id, path: base, title, big } = REGIONS[name as keyof typeof REGIONS];

export default defineConfig({
  base,
  plugins: [
    react(), tailwindcss(),
    {
      name: 'region-page',
      transformIndexHtml: (html) => ({
        html: html.replace('%TITLE%', title),
        // Same addresses as getMeta() and getRecent() in src/lib/api.ts, or the browser downloads them twice.
        // The metadata comes first because county requests depend on it.
        tags: [
          ...[`/api/meta?region=${id}`, ...(big ? ['time', 'list'].map((part) => `${recentPath(big)}&part=${part}`) : [])]
            .map((href) => ({ tag: 'link', injectTo: 'head' as const, attrs: { rel: 'preload', href, as: 'fetch', crossorigin: true } })),
          // Visitor statistics, shared with the homepage (forkcheck-home/public/stats.js).
          ...(hosted ? [{ tag: 'script', injectTo: 'head' as const, attrs: { defer: true, src: '/stats.js' } }] : []),
        ],
      }),
    },
    landing(Object.values(REGIONS).map((r) => r.path)),
  ],
  resolve: { alias: { '#region': fileOf(name) } },
  build: { outDir: `dist${base}`, target: 'es2022', chunkSizeWarningLimit: 1200, assetsInlineLimit: 0 },
  // Develop: run python3 webapp/server/server.py --no-open --dev-port 5173
  server: { host: '127.0.0.1', port: 5173, strictPort: true, proxy: { '/api': 'http://127.0.0.1:8765' } },
  test: {
    env: { BASE_URL: base }, include: ['src/**/*.test.ts'], css: true,
    // npm run coverage. Files no test touches count too; the page as a whole is covered by tests/smoke.mjs.
    coverage: {
      include: ['src/**/*.{ts,tsx}'],
      // Codecov reads the lcov file and needs paths from the repository root.
      reporter: ['text-summary', 'json-summary', 'html', ['lcovonly', { projectRoot: '..' }]],
    },
  },
});
