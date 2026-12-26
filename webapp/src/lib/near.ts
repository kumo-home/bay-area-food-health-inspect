import type { Place } from './types';
import { t } from './lang';

export interface Near {
  lat: number;
  lng: number;
  label: string;
  miles: number;
  /** From browser geolocation, not searched address */
  me: boolean;
  /** Pinned on map, no address */
  pin?: boolean;
  /** Verifying visit locations. Only plot one point and circle. No dragging allowed. */
  fixed?: boolean;
}
const M_PER_MILE = 1609.344;

/** Where to start when sorting by distance. me is the location from the map's pin, shop is the selected
 * restaurant. */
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

/** Display location names on the interface. The user's position and pin have no address; location names
 * must change with language. */
export const nearName = (n: Near) => (n.me ? t('附近', 'Nearby') : n.pin ? t('地图上选的位置', 'Pinned spot') : n.label);

const milesText = (d: number) => (d < 0.05 ? t('不到 0.1 英里', 'under 0.1 mi') : t(`${d.toFixed(1)} 英里`, `${d.toFixed(1)} mi`));

/** Keep only restaurants within radius, in original order */
export function filterNear(places: Place[], near: Near): Place[] {
  return places.map((p) => ({ p, d: milesTo(near, p) })).filter((x) => x.d <= near.miles).map(({ p, d }) => ({ ...p, away: milesText(d) }));
}

/** Near first, distance from 'from' count. Same distance keep original order; no coordinates last. */
export function byDistance(places: Place[], from: Origin): Place[] {
  return places.map((p) => ({ p, d: milesTo(from, p) })).sort((a, b) => (a.d === b.d ? 0 : a.d - b.d))
    .map(({ p, d }) => ({ ...p, away: d === Infinity || from.id === `shop:${p.key}` ? undefined : milesText(d) }));
}

/** Circle on the map */
export function ring(near: Near): [number, number][] {
  const r = (near.miles * M_PER_MILE) / 111_320;
  const k = Math.cos((near.lat * Math.PI) / 180);
  return Array.from({ length: 65 }, (_, i) => [near.lng + (r * Math.cos((i / 32) * Math.PI)) / k, near.lat + r * Math.sin((i / 32) * Math.PI)]);
}

/** Should we fetch address suggestions from Esri while typing? Like the address, but the restaurant
 * list doesn't have a store with that name */
export function wantsSuggest(text: string, shops: Place[]): boolean {
  const t = text.trim().toLowerCase();
  return guess(t) === 'address' && !shops.some((s) => s.name.toLowerCase().includes(t));
}

/** Street name not fully filled, e.g., '10123 N'. At this point, looking up the full address will fail
 * to find it. */
export const halfTyped = (text: string) => !/^\d+[a-z]?\s+(?:[nsew]\.?\s+)?(?:[a-z\d]{2}|[a-z]\s+[a-z]{2})/i.test(text.trim());

export type Guess = 'empty' | 'zip' | 'address' | 'name';
/** Five digits denote a ZIP code. Accept multiple ZIPs, a numbered street address or a restaurant name. */
export function guess(text: string): Guess {
  const t = text.trim();
  if (!t) return 'empty';
  if (/^\d{5}(?:[\s,，、]+\d{0,5})*$/.test(t)) return 'zip';
  return /^\d+[a-z]?\s+(?=.*[a-z])[a-z\d]/i.test(t) ? 'address' : 'name';
}
