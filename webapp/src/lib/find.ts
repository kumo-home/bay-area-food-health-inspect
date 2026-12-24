import { lang } from './lang';
import type { County, FindResult, Shop } from './types';

/** 一次现查：六个县各自回来 */
export interface Live {
  text: string;
  waiting: County[];
  got: FindResult[];
  /** 没回应的县 */
  down: County[];
  error: string;
  pick?: Shop;
  /** 快的县都该回来了。相近的店名这时才列，免得刚列出来又被同名的往下挤 */
  settled: boolean;
}
/** 等这么久就算 settled，毫秒 */
export const SETTLE = 1000;
export const newLive = (text: string, waiting: County[], pick?: Shop): Live => ({ text, waiting, got: [], down: [], error: '', settled: false, pick });

type Found = Shop & { closed?: boolean };

/** 合并各县的结果。先回来的在前，后回来的接在后面，正要点的那一行就不会跳走。各县自己的已把关闭的放在最后。名字相近的另放 */
export function foundShops(got: FindResult[]): { same: Found[]; near: Found[]; more: boolean; english: boolean } {
  const list = (near: boolean): Found[] => got.filter((r) => r.near === near).flatMap((r) => r.items)
    .map((i) => ({ id: i.id, county: i.county, name: i.name, address: i.address, city: i.city, zip: i.postal_code, lat: i.lat, lng: i.lng, last: i.last ?? '', closed: i.closed }));
  return { same: list(false), near: list(true), more: got.some((r) => r.more), english: got.some((r) => r.status === 'need_english') };
}

const HISTORY = 5;
/** 最近从搜索里打开的店，新的在前。只存在这个浏览器里 */
export const remember = (old: Shop[], s: Shop): Shop[] => [s, ...old.filter((x) => x.id !== s.id)].slice(0, HISTORY);

/** 2026-12-02 或 2026-12 -> 2026年12月 */
export function byMonth(date: string): string {
  const [y, m] = date.split('-').map(Number);
  return lang() === 'zh' ? `${y}年${m}月` : new Date(y!, m! - 1).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
}
