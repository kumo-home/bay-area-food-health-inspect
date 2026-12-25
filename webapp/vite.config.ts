import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
// @ts-expect-error 纯 JS，没有类型声明
import { landing } from './tools/landing.mjs';

/** 湾区地图所在的子路径。server/server.py 的 BASE 和 vercel.json 的缓存规则要一起改，test_cloud.py 会核对 */
const BASE = '/sf-bay-area/';

export default defineConfig({
  base: BASE,
  plugins: [react(), tailwindcss(), landing(BASE)],
  build: { outDir: `dist${BASE}`, target: 'es2022', chunkSizeWarningLimit: 1200, assetsInlineLimit: 0 },
  // 开发时先运行 python3 webapp/server/server.py --no-open --dev-port 5173
  server: { host: '127.0.0.1', port: 5173, strictPort: true, proxy: { '/api': 'http://127.0.0.1:8765' } },
  test: { env: { BASE_URL: BASE }, include: ['src/**/*.test.ts'], css: true },
});
