import { lang } from './lang';
import type { County, FindResult, Shop } from './types';

/** One search, with what each county returned */
export interface Live {
  text: string;
  waiting: County[];
  got: FindResult[];
  /** County with no response */
  down: County[];
  error: string;
  pick?: Shop;
  /** Quick county returns are due. Only nearby restaurant names appear now, to avoid being pushed down by
   * duplicates. */
  settled: boolean;
}
/** Wait this long and it's settled, in milliseconds */
export const SETTLE = 1000;
export const newLive = (text: string, waiting: County[], pick?: Shop): Live => ({ text, waiting, got: [], down: [], error: '', settled: false, pick });

type Found = Shop & { closed?: boolean };

/** Merge county results. Earlier returns come first, so the highlighted row stays in place. Each county
 * already moves closed entries to the end. Group similar names separately. */
export function foundShops(got: FindResult[]): { same: Found[]; near: Found[]; more: boolean; english: boolean } {
  const list = (near: boolean): Found[] => got.filter((r) => r.near === near).flatMap((r) => r.items)
    .map((i) => ({ id: i.id, county: i.county, name: i.name, address: i.address, city: i.city, zip: i.postal_code, lat: i.lat, lng: i.lng, last: i.last ?? '', closed: i.closed }));
  return { same: list(false), near: list(true), more: got.some((r) => r.more), english: got.some((r) => r.status === 'need_english') };
}

const HISTORY = 5;
/** Recently opened restaurants in search, new ones first. Only exists in this browser. */
export const remember = (old: Shop[], s: Shop): Shop[] => [s, ...old.filter((x) => x.id !== s.id)].slice(0, HISTORY);

/** Format a day or month as a localized month label. */
export function byMonth(date: string): string {
  const [y, m] = date.split('-').map(Number);
  return lang() === 'zh' ? `${y}年${m}月` : new Date(y!, m! - 1).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
}
