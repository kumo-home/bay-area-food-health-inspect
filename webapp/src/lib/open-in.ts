import type { Place } from './types';

const url = (base: string, params: Record<string, string>) => `${base}?${Object.entries(params).map(([k, v]) => `${k}=${encodeURIComponent(v).replaceAll('%2C', ',')}`).join('&')}`;

export const googleMaps = (name: string, address: string) => url('https://www.google.com/maps/search/', { api: '1', query: `${name} ${address}` });

/** Yelp doesn't have a direct link from an address to a restaurant; you must search by restaurant name
 * plus address, and the first result is usually */
export const yelp = (name: string, address: string) => url('https://www.yelp.com/search', { find_desc: name, find_loc: address });

export const isApple = () => /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent);

/** Opens the restaurant in Apple Maps. Omit estimated coordinates; use address instead. */
export function appleMaps(p: Pick<Place, 'name' | 'lat' | 'lng' | 'approx'>, address: string): string {
  const point: Record<string, string> = p.lat != null && p.lng != null && !p.approx ? { coordinate: `${p.lat},${p.lng}` } : {};
  return url('https://maps.apple.com/place', { address, ...point, name: p.name });
}

/**
 * What the share sheet hands to a navigation app: the street address only, never the restaurant name,
 * so that the app cannot take the name as the destination. Tesla's iPhone app reportedly rejects plain
 * text but accepts Apple Maps `daddr` links; Android gets a Google Maps link.
 */
export const destinationLink = (address: string, apple = isApple()) => apple
  ? url('https://maps.apple.com/', { daddr: address, dirflg: 'd' })
  : url('https://www.google.com/maps/search/', { api: '1', query: address });
