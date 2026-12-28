import { cpSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';

const at = (path) => new URL(`../${path}`, import.meta.url);

/** Vite plugin: copy the homepage (forkcheck-home/public/, plain static files) into dist/, next to the regional
 * subdirectories. Each region is a separate build into the same dist/, so leave the others' folders alone;
 * Vite empties its own. */
export const landing = (paths) => ({
  name: 'landing',
  apply: 'build',
  buildStart() {
    const regions = new Set(paths.map((path) => path.replaceAll('/', '')));
    for (const name of existsSync(at('dist')) ? readdirSync(at('dist')) : []) {
      if (!regions.has(name)) rmSync(at(`dist/${name}`), { recursive: true, force: true });
    }
  },
  closeBundle() {
    mkdirSync(at('dist'), { recursive: true });
    cpSync(at('../forkcheck-home/public'), at('dist'), { recursive: true });
  },
});
