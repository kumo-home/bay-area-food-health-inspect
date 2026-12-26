export type Lang = 'zh' | 'en';

/** If the browser language has Chinese, use Chinese, even if it comes after English. */
export const browserLang = (languages: readonly string[]): Lang => (languages.some((l) => /^zh\b/i.test(l)) ? 'zh' : 'en');

let now: Lang = 'zh';
export const lang = () => now;
export const setLang = (l: Lang) => { now = l; };

/** Two languages together: edit one sentence at a time without missing the other. Call during
 * rendering, not in module-level constants. */
export const t = (zh: string, en: string) => (now === 'en' ? en : zh);
/** 2 places */
export const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
