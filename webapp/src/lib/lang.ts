import { useStored } from './hooks';

export type Lang = 'zh' | 'en';

/** 浏览器的语言里有中文就用中文，哪怕排在英文后面 */
export const browserLang = (languages: readonly string[]): Lang => (languages.some((l) => /^zh\b/i.test(l)) ? 'zh' : 'en');

let now: Lang = 'zh';
export const lang = () => now;
export const setLang = (l: Lang) => { now = l; };

/** 两种语言写在一起，改一句时不会漏掉另一句。要在渲染时调用，不能放进模块顶层的常量 */
export const t = (zh: string, en: string) => (now === 'en' ? en : zh);
/** 英文的单复数：count(2, 'place') → "2 places" */
export const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** App 最先调用，之后这次渲染里的 t() 都用新语言。chosen 为 null 时跟随浏览器 */
export function useLang(): { lang: Lang; chosen: Lang | null; choose(l: Lang | null): void } {
  const [chosen, choose] = useStored<Lang | null>('lang', null);
  const l = chosen ?? browserLang(navigator.languages);
  setLang(l);
  return { lang: l, chosen, choose };
}
