import { REDACTED } from './server-text';

/** 浏览器自带的翻译（Translator API），在用户自己的设备上翻，文字不会发出去 */
interface Translator { translate(text: string): Promise<string> }
interface TranslatorApi {
  create(options: { sourceLanguage: string; targetLanguage: string; signal: AbortSignal; monitor(m: EventTarget): void }): Promise<Translator>;
}
const api = (globalThis as { Translator?: TranslatorApi }).Translator;
export const BUILT_IN = !!api;

/** 检查员的行话缩写，机器翻译认不出来，先写全 */
const SHORTHAND: [RegExp, string][] = [
  [/\[(?:CA|Corrective Action)\]:?/gi, 'Corrective action:'],
  [/\[COS\]:?/gi, 'Corrected on site:'],
  [/\bPHF'?s\b/g, 'potentially hazardous foods'],
  [/\bPHF\b/g, 'potentially hazardous food'],
  [/\bPIC\b/g, 'person in charge'],
  [/\bVC&D\b/g, 'voluntary condemnation and destruction'],
];
export const spellOut = (text: string) => SHORTHAND.reduce((s, [re, full]) => s.replace(re, full), text.replaceAll(REDACTED, '[email hidden]'));

/** Google 翻译网页版一次最多 5,000 字符 */
export const googleLink = (text: string) => `https://translate.google.com/?${new URLSearchParams({ sl: 'en', tl: 'zh-CN', op: 'translate', text: spellOut(text).slice(0, 5000) })}`;

/** 语言包下载这么久没有动静就放弃，免得一直转 */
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

/** 要在点击里调用：第一次用时浏览器要下载语言包，只在用户操作后才允许。逐行翻，保留原来的分段 */
export async function translate(text: string, onProgress: (loaded: number) => void): Promise<string> {
  ready ??= load(onProgress).catch((e) => { ready = null; throw e; });
  const translator = await ready;
  const lines: string[] = [];
  for (const line of spellOut(text).split('\n')) lines.push(line.trim() && await translator.translate(line.trim()));
  return lines.join('\n');
}
