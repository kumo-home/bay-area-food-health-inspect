import type { Place } from './types';
import { t } from './lang';

export interface Near {
  lat: number;
  lng: number;
  label: string;
  miles: number;
  /** 来自浏览器定位，不是搜来的地址 */
  me: boolean;
  /** 用图钉在地图上选的，没有地址 */
  pin?: boolean;
  /** 正在确认去过哪家店的地点。只画一个点和圆圈，不能拖 */
  fixed?: boolean;
}
const M_PER_MILE = 1609.344;

/** 按距离排序时从哪里算起。me 是地图上的定位按钮给的位置，shop 是选过的一家店 */
export interface Origin {
  id: 'around' | 'me' | `shop:${string}`;
  lat: number;
  lng: number;
  label: string;
}

export function milesTo(near: { lat: number; lng: number }, p: { lat: number | null; lng: number | null }): number {
  if (p.lat == null || p.lng == null) return Infinity;
  const k = Math.cos((near.lat * Math.PI) / 180);
  return Math.hypot((p.lng - near.lng) * k, p.lat - near.lat) * 111_320 / M_PER_MILE;
}

/** 写在界面上的地点名。自己的位置和图钉都没有地址，换语言时名字也要跟着变 */
export const nearName = (n: Near) => (n.me ? t('附近', 'Nearby') : n.pin ? t('地图上选的位置', 'Pinned spot') : n.label);

const milesText = (d: number) => (d < 0.05 ? t('不到 0.1 英里', 'under 0.1 mi') : t(`${d.toFixed(1)} 英里`, `${d.toFixed(1)} mi`));

/** 只留半径内的店，顺序不变 */
export function filterNear(places: Place[], near: Near): Place[] {
  return places.map((p) => ({ p, d: milesTo(near, p) })).filter((x) => x.d <= near.miles).map(({ p, d }) => ({ ...p, away: milesText(d) }));
}

/** 近的在前，距离也从 from 算起。一样远的保持原来的先后，没有坐标的排在最后 */
export function byDistance(places: Place[], from: Origin): Place[] {
  return places.map((p) => ({ p, d: milesTo(from, p) })).sort((a, b) => (a.d === b.d ? 0 : a.d - b.d))
    .map(({ p, d }) => ({ ...p, away: d === Infinity || from.id === `shop:${p.key}` ? undefined : milesText(d) }));
}

/** 画在地图上的圆 */
export function ring(near: Near): [number, number][] {
  const r = (near.miles * M_PER_MILE) / 111_320;
  const k = Math.cos((near.lat * Math.PI) / 180);
  return Array.from({ length: 65 }, (_, i) => [near.lng + (r * Math.cos((i / 32) * Math.PI)) / k, near.lat + r * Math.sin((i / 32) * Math.PI)]);
}

/** 要不要边打边向 Esri 要地址提示：像地址，而且名单里没有店叫这个名字 */
export function wantsSuggest(text: string, shops: Place[]): boolean {
  const t = text.trim().toLowerCase();
  return guess(t) === 'address' && !shops.some((s) => s.name.toLowerCase().includes(t));
}

/** 街名还没写完，比如“10123 N”。这时去查完整地址一定查不到 */
export const halfTyped = (text: string) => !/^\d+[a-z]?\s+(?:[nsew]\.?\s+)?(?:[a-z\d]{2}|[a-z]\s+[a-z]{2})/i.test(text.trim());

export type Guess = 'empty' | 'zip' | 'address' | 'name';
/** 只有五位数字是邮编，可以一次粘贴几个；门牌号加街名是地址；其余当店名 */
export function guess(text: string): Guess {
  const t = text.trim();
  if (!t) return 'empty';
  if (/^\d{5}(?:[\s,，、]+\d{0,5})*$/.test(t)) return 'zip';
  return /^\d+[a-z]?\s+(?=.*[a-z])[a-z\d]/i.test(t) ? 'address' : 'name';
}
