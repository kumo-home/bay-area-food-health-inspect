import { guess } from './near';
import { searchPlaces } from './search';
import type { Place } from './types';
import type { Bounds } from '../map/engine';

export const DEFAULT_DAYS = '30';

/** 先在整个范围内搜索，再选县，切县前就能看到各县实际命中数。 */
export function matchPlaces(places: Place[], query: string) {
  const kind = guess(query);
  const found = searchPlaces(places, kind === 'zip' ? '' : query);
  // 输入邮编或地址时先保留原名单；像 7 Leaves 的店名仍按原样匹配。
  if (kind === 'zip' || (kind === 'address' && (found.near || !found.places.length))) {
    return { places, near: false, filterText: '' };
  }
  return { ...found, filterText: query.trim() };
}

export function inBounds(places: Place[], bounds: Bounds | null) {
  if (!bounds) return places;
  const [w, s, e, n] = bounds;
  return places.filter((p) => p.lng != null && p.lat != null && p.lng >= w && p.lng <= e && p.lat >= s && p.lat <= n);
}

export function forCounty(places: Place[], county: string | null) {
  return county ? places.filter((p) => p.county === county) : places;
}

export function countyCounts(places: Place[]) {
  const counts: Record<string, number> = {};
  for (const p of places) counts[p.county] = (counts[p.county] ?? 0) + 1;
  return counts;
}
