import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

const at = (path) => new URL(`../${path}`, import.meta.url);

/** Vite 插件：把根目录 / 的提示页（landing/）放进 dist/，和各地区的子目录并列 */
export const landing = (base) => ({
  name: 'landing',
  apply: 'build',
  buildStart: () => rmSync(at('dist'), { recursive: true, force: true }),
  closeBundle() {
    mkdirSync(at('dist'), { recursive: true });
    for (const f of ['index.html', 'landing.js']) writeFileSync(at(`dist/${f}`), readFileSync(at(`landing/${f}`), 'utf8').replaceAll('%BASE%', base));
  },
});
