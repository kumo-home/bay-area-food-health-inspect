import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

const at = (path) => new URL(`../${path}`, import.meta.url);

/** Vite plugin: Move the landing page (landing/) into dist/ and place it at the same level as regional
 * subdirectories. */
export const landing = (base) => ({
  name: 'landing',
  apply: 'build',
  buildStart: () => rmSync(at('dist'), { recursive: true, force: true }),
  closeBundle() {
    mkdirSync(at('dist'), { recursive: true });
    for (const f of ['index.html', 'landing.js']) writeFileSync(at(`dist/${f}`), readFileSync(at(`landing/${f}`), 'utf8').replaceAll('%BASE%', base));
  },
});
