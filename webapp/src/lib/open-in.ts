import type { Place } from './types';

const url = (base: string, params: Record<string, string>) => `${base}?${Object.entries(params).map(([k, v]) => `${k}=${encodeURIComponent(v).replaceAll('%2C', ',')}`).join('&')}`;

export const googleMaps = (name: string, address: string) => url('https://www.google.com/maps/search/', { api: '1', query: `${name} ${address}` });

/** Yelp 没有按地址直达某家店的链接，只能按店名加地址搜索，通常第一条就是 */
export const yelp = (name: string, address: string) => url('https://www.yelp.com/search', { find_desc: name, find_loc: address });

export const isApple = () => /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent);

/**
 * 交给导航类 App 的地点。Tesla 的 iPhone 版据说只收地图链接，不收纯文字，所以给系统自带地图的链接，
 * 写法和苹果地图自己分享的一样；安卓上给 Google 地图的。估算的坐标不放进去，以地址为准。
 */
export function mapLink(p: Pick<Place, 'name' | 'lat' | 'lng' | 'approx'>, address: string, apple = isApple()): string {
  if (!apple) return googleMaps(p.name, address);
  const point: Record<string, string> = p.lat != null && p.lng != null && !p.approx ? { coordinate: `${p.lat},${p.lng}` } : {};
  return url('https://maps.apple.com/place', { address, ...point, name: p.name });
}
