import { REDACTED } from './server-text';

/** Browser's built-in translator (Translator API) translates text on the user's device — no data is
 * sent outside. */
interface Translator { translate(text: string): Promise<string> }
interface TranslatorApi {
  create(options: { sourceLanguage: string; targetLanguage: string; signal: AbortSignal; monitor(m: EventTarget): void }): Promise<Translator>;
}
const api = (globalThis as { Translator?: TranslatorApi }).Translator;
export const BUILT_IN = !!api;

/** Expand inspector abbreviations before translating. */
const SHORTHAND: [RegExp, string][] = [
  [/\[(?:CA|Corrective Action)\]:?/gi, 'Corrective action:'],
  [/\[COS\]:?/gi, 'Corrected on site:'],
  [/\bPHF'?s\b/g, 'potentially hazardous foods'],
  [/\bPHF\b/g, 'potentially hazardous food'],
  [/\bPIC\b/g, 'person in charge'],
  [/\bVC&D\b/g, 'voluntary condemnation and destruction'],
];
export const spellOut = (text: string) => SHORTHAND.reduce((s, [re, full]) => s.replace(re, full), text.replaceAll(REDACTED, '[email hidden]'));

/** Google Translate web version supports up to 5,000 characters per page. */
export const googleLink = (text: string) => `https://translate.google.com/?${new URLSearchParams({ sl: 'en', tl: 'zh-CN', op: 'translate', text: spellOut(text).slice(0, 5000) })}`;

/** Abandon language pack download after long inactivity to avoid endless spinning */
const STALLED_MS = 30_000;
let ready: Promise<Translator> | null = null;

function load(onProgress: (loaded: number) => void): Promise<Translator> {
  const stop = new AbortController();
  let timer = setTimeout(() => stop.abort(), STALLED_MS);
  const created = api!.create({
    sourceLanguage: 'en',
    targetLanguage: 'zh',
    signal: stop.signal,
    monitor: (m) => m.addEventListener('downloadprogress', (e) => {
      clearTimeout(timer);
      timer = setTimeout(() => stop.abort(), STALLED_MS);
      onProgress((e as ProgressEvent).loaded);
    }),
  });
  return created.finally(() => clearTimeout(timer));
}

/** Call on click: Download language pack on first use, only after user interaction. */
export async function translate(text: string, onProgress: (loaded: number) => void): Promise<string> {
  ready ??= load(onProgress).catch((e) => { ready = null; throw e; });
  const translator = await ready;
  const lines: string[] = [];
  for (const line of spellOut(text).split('\n')) lines.push(line.trim() && await translator.translate(line.trim()));
  return lines.join('\n');
}
