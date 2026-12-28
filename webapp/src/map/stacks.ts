import type { Place } from '../lib/types';

/** Coordinates come from the address, so shops with the same address share the exact point. */
export const stackKey = (p: Pick<Place, 'lat' | 'lng'>) => `stack:${p.lat},${p.lng}`;

/** Rated maps show every shop, and one address can have over a hundred (a mall, a market). Give those one
 * marker that lists its shops, instead of spreading icons over the block. */
export function stacks(places: Place[]) {
  const at = new Map<string, { key: string; lng: number; lat: number; places: Place[] }>();
  for (const place of places) {
    if (place.lat == null || place.lng == null) continue;
    const key = stackKey(place);
    const group = at.get(key);
    if (group) group.places.push(place);
    else at.set(key, { key, lng: place.lng, lat: place.lat, places: [place] });
  }
  const all = [...at.values()];
  return {
    single: all.flatMap(({ places, lng, lat }) => (places.length === 1 ? [{ place: places[0]!, lng, lat }] : [])),
    groups: all.filter((g) => g.places.length > 1),
  };
}
