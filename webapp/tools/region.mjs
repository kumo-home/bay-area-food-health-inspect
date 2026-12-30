import { fileURLToPath } from 'node:url';

/** The parts of vite.config.ts that need Node: which region was asked for, and the file that describes it. */
export const asked = process.env.REGION || '';

/** True for the build that goes online, see vercel.json. */
export const hosted = process.env.VITE_HOSTED === '1';
export const fileOf = (name) => fileURLToPath(new URL(`../src/regions/${name}.ts`, import.meta.url));
