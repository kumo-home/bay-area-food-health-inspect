import * as region from '#region';
import type { Feature, FeatureCollection, MultiPolygon, Polygon } from 'geojson';
import { t } from './lang';

export type ZipFeature = Feature<Polygon | MultiPolygon, { zip: string; x: number; y: number }>;
export type ZipData = FeatureCollection<Polygon | MultiPolygon, { zip: string; x: number; y: number }>;
export type Box = [west: number, south: number, east: number, north: number];

export interface Zip {
  feature: ZipFeature;
  box: Box;
}
export type Zips = ReadonlyMap<string, Zip>;

/** Include a buffer along ZIP boundaries so restaurants on both sides of a street are visible. */
const EDGE_M = 50;
const M_PER_DEG = 111_320;

const polygons = (f: ZipFeature) => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates);

export function indexZips(data: ZipData): Zips {
  return new Map(data.features.map((feature) => {
    const box: Box = [180, 90, -180, -90];
    for (const [ring] of polygons(feature)) {
      for (const [x, y] of ring as [number, number][]) {
        box[0] = Math.min(box[0], x);
        box[1] = Math.min(box[1], y);
        box[2] = Math.max(box[2], x);
        box[3] = Math.max(box[3], y);
      }
    }
    return [feature.properties.zip, { feature, box }];
  }));
}

export const zipText = (picked: string[]) => (picked.length > 2 ? t(`${picked.length} 个邮编`, `${picked.length} ZIP codes`) : t(`邮编 ${picked.join('、')}`, `ZIP ${picked.join(', ')}`));
export const noZip = (missing: string[]) => t(`没有 ${missing.join('、')} 的边界。可能不在${region.name()}，或者是信箱专用的邮编。`, `No boundary for ${missing.join(', ')}. It may be outside ${region.name()} or a PO box ZIP code.`);

let loading: Promise<Zips> | null = null;

/** Boundary file is about 90 KB and loads only when using ZIP codes */
export function loadZips(): Promise<Zips> {
  loading ??= fetch(region.zipsUrl).then((r) => {
    if (!r.ok) throw new Error(String(r.status));
    return r.json() as Promise<ZipData>;
  }).then(indexZips);
  loading.catch(() => { loading = null; });
  return loading;
}

/** Within the boundary or within EDGE_M meters of the boundary */
export function inZip(zip: Zip, lng: number, lat: number): boolean {
  const kx = M_PER_DEG * Math.cos((lat * Math.PI) / 180);
  const [w, s, e, n] = zip.box;
  if (lng < w - EDGE_M / kx || lng > e + EDGE_M / kx || lat < s - EDGE_M / M_PER_DEG || lat > n + EDGE_M / M_PER_DEG) return false;
  let inside = false;
  for (const rings of polygons(zip.feature)) {
    for (const ring of rings) {
      for (let i = 1; i < ring.length; i++) {
        const ax = (ring[i - 1]![0]! - lng) * kx;
        const ay = (ring[i - 1]![1]! - lat) * M_PER_DEG;
        const dx = (ring[i]![0]! - lng) * kx - ax;
        const dy = (ring[i]![1]! - lat) * M_PER_DEG - ay;
        if ((ay > 0) !== (ay + dy > 0) && ax - (ay * dx) / dy > 0) inside = !inside;
        const len = dx * dx + dy * dy;
        const t = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0;
        if (Math.hypot(ax + t * dx, ay + t * dy) <= EDGE_M) return true;
      }
    }
  }
  return inside;
}

/** Prefer the official ZIP when coordinates are missing. Only accept a fallback ZIP after the state to
 * avoid mistaking a street number for it. */
const written = (address: string) => /\bCA,?\s+(\d{5})\b/.exec(address)?.[1];

export function filterByZip<T extends { lng: number | null; lat: number | null; where: string; zip?: string }>(places: T[], picked: string[], zips: Zips): T[] {
  const areas = picked.flatMap((z) => zips.get(z) ?? []);
  return places.filter((p) => (p.lng != null && p.lat != null
    ? areas.some((z) => inZip(z, p.lng!, p.lat!))
    : picked.includes(p.zip || written(p.where) || '')));
}

/** Extract a complete five-digit ZIP code; keep any incomplete ones in the input field */
export function takeZips(text: string): { found: string[]; rest: string } {
  const found = text.match(/(?<!\d)\d{5}(?!\d)/g) ?? [];
  return { found: [...new Set(found)], rest: found.length ? '' : text.replace(/[^\d\s,，、]/g, '').slice(0, 5) };
}
