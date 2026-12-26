/** Parse Timeline files in the browser. Files, visit times and home and work locations stay local. Keep
 * these rules aligned with tools/timeline-restaurants and the shared visit fixtures. */
import type { ImportResult, PlaceName, VisitedPlace } from './types';
import { t } from './lang';

type Row = Record<string, any>;

export interface Visit {
  id: string;
  start: number;
  end: number;
  lat: number | null;
  lng: number | null;
  kind: 'home' | 'work' | 'other';
  /** Only the old Takeout version includes restaurant names and addresses */
  name: string;
  address: string;
}

export interface Stay {
  id: string;
  lat: number | null;
  lng: number | null;
  name: string;
  address: string;
  visits: number;
  last: number;
  /** Start time of each visit for time-based filtering. Only in memory. */
  times: number[];
  /** Names of restaurants in favorite list. Timeline entries don't include this field. */
  saved?: string;
}

export interface StayRules { minMinutes: number; nearWork: number }

const MAX_FILE = 200 * 1024 * 1024;
/** Bay Area coverage: south to Gilroy, north to Santa Rosa / Napa, east to Livermore / Tracy */
const BAY = { south: 36.95, north: 38.6, west: -123.1, east: -121.2 };
/** spare: when position is off, add a few degrees outside the boundary */
export const inBay = (lat: number, lng: number, spare = 0) => lat >= BAY.south - spare && lat <= BAY.north + spare && lng >= BAY.west - spare && lng <= BAY.east + spare;

function parseTime(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number' || /^\d+$/.test(String(value))) return Number(value); // Old version of …TimestampMs
  let text = String(value);
  if (!/(Z|[+-]\d\d:?\d\d)$/i.test(text)) text += 'Z'; // No timezone specified defaults to UTC, not the device's local timezone
  const ms = Date.parse(text);
  return Number.isNaN(ms) ? null : ms;
}

/** 'geo:37.1,-122.1' / '37.1°, -122.1°' / { latLng: … } */
function parseLatLng(value: any): [number, number] | [null, null] {
  const text = value && typeof value === 'object' ? value.latLng || value.point : value;
  const nums = String(text ?? '').match(/-?\d+(?:\.\d+)?/g);
  return nums && nums.length >= 2 ? [Number(nums[0]), Number(nums[1])] : [null, null];
}

function kindOf(value: unknown): Visit['kind'] {
  const text = String(value ?? '').toLowerCase();
  return text.includes('home') ? 'home' : text.includes('work') ? 'work' : 'other';
}

/** iPhone and new Android: same structure, just different field names and coordinate format */
function fromSegments(rows: Row[]): Visit[] {
  return rows.flatMap((s) => {
    const v = s?.visit;
    // Level 1 is outside the mall or plaza; Level 0 is the restaurant itself.
    if (!v || String(v.hierarchyLevel ?? 0) !== '0') return [];
    const c = v.topCandidate ?? {};
    const id = c.placeID || c.placeId;
    const start = parseTime(s.startTime);
    const end = parseTime(s.endTime);
    if (!id || start === null || end === null) return [];
    const [lat, lng] = parseLatLng(c.placeLocation);
    return [{ id: String(id), start, end, lat, lng, kind: kindOf(c.semanticType), name: '', address: '' }];
  });
}

function fromTakeout(rows: Row[]): Visit[] {
  return rows.flatMap((o) => {
    const l = o?.placeVisit?.location;
    const d = o?.placeVisit?.duration ?? {};
    const start = parseTime(d.startTimestamp || d.startTimestampMs);
    const end = parseTime(d.endTimestamp || d.endTimestampMs);
    if (!l?.placeId || start === null || end === null) return [];
    return [{
      id: String(l.placeId), start, end,
      lat: typeof l.latitudeE7 === 'number' ? l.latitudeE7 / 1e7 : null,
      lng: typeof l.longitudeE7 === 'number' ? l.longitudeE7 / 1e7 : null,
      kind: kindOf(l.semanticType), name: l.name || '', address: (l.address || '').replaceAll('\n', ', '),
    }];
  });
}

export function parseExport(data: any): Visit[] {
  if (Array.isArray(data)) return fromSegments(data);
  if (Array.isArray(data?.semanticSegments)) return fromSegments(data.semanticSegments);
  if (Array.isArray(data?.timelineObjects)) return fromTakeout(data.timelineObjects);
  throw new Error(t('看不懂这个文件：需要 Google Maps 时间线导出的 JSON。', 'This file is not recognized. A JSON export of your Google Maps Timeline is needed.'));
}

/** Old Takeout: one file per month, select multiple at once. onFile: index of first file to read */
export async function readTimeline(files: File[], onFile?: (n: number) => void): Promise<Visit[]> {
  if (files.reduce((n, f) => n + f.size, 0) > MAX_FILE) throw new Error(t('文件超过 200 MB，太大了。', 'The file is over 200 MB, which is too large.'));
  const visits: Visit[] = [];
  for (const [n, f] of files.entries()) {
    onFile?.(n + 1);
    // Read one, stay, don't load all files into memory
    const data = JSON.parse(await f.text());
    if (files.length > 1 && !Array.isArray(data?.timelineObjects)) throw new Error(t('一次选多个文件只支持旧版 Takeout 的月份文件。', 'Several files at once only works for the monthly files from the old Takeout format.'));
    for (const v of parseExport(data)) visits.push(v);
  }
  return visits;
}

function meters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dy = (lat1 - lat2) * 111_320;
  const dx = (lng1 - lng2) * 111_320 * Math.cos(((lat1 + lat2) / 2) * (Math.PI / 180));
  return Math.hypot(dx, dy);
}

/** Remove home, business, and businesses near companies, short stays, and those outside the Bay Area.
 * Then group by location. */
export function selectStays(visits: Visit[], opts: StayRules): Stay[] {
  // Companies often have only a few locations, but thousands of visits; dedupe and cluster by distance
  const work = [...new Map(visits.filter((v) => v.kind === 'work' && v.lat !== null).map((v) => [`${v.lat},${v.lng}`, v])).values()];
  const stays = new Map<string, Stay>();
  for (const v of visits) {
    if (v.kind !== 'other' || (v.end - v.start) / 60_000 < opts.minMinutes) continue;
    if (v.lat !== null && v.lng !== null) {
      const { lat, lng } = v;
      if (!inBay(lat, lng)) continue;
      if (opts.nearWork && work.some((w) => meters(lat, lng, w.lat!, w.lng!) <= opts.nearWork)) continue;
    }
    const s = stays.get(v.id) ?? { id: v.id, lat: null, lng: null, name: '', address: '', visits: 0, last: 0, times: [] };
    stays.set(v.id, {
      id: v.id, lat: v.lat ?? s.lat, lng: v.lng ?? s.lng, name: v.name || s.name, address: v.address || s.address,
      visits: s.visits + 1, last: Math.max(s.last, v.start), times: [...s.times, v.start],
    });
  }
  return [...stays.values()];
}

/** '898 S Bascom Ave, San Jose, CA 95128, USA' -> ['898 S Bascom Ave', 'San Jose'] */
export function splitAddress(address: string): [string, string] {
  const parts = address.split(',').map((p) => p.trim()).filter(Boolean);
  if (['USA', 'United States'].includes(parts.at(-1) ?? '')) parts.pop();
  if (parts.length >= 3 && /^[A-Z]{2}( \d{5}(-\d{4})?)?$/.test(parts.at(-1)!)) return [parts.slice(0, -2).join(', '), parts.at(-2)!];
  return [parts[0] ?? '', parts[1] ?? ''];
}

/** Locations without restaurant names. Sorted, but no clear indication of visit order. */
export const unnamed = (stays: Stay[], names: ReadonlyMap<string, PlaceName>) => stays.filter((s) => !s.name && !names.has(s.id)).map((s) => s.id).sort();

const localDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' });

/** Bay Area dates */
export const dayOf = (ms: number) => localDay.format(ms);

export function toResult(stays: Stay[], names: ReadonlyMap<string, PlaceName>): ImportResult {
  // Know the type: keep only restaurants. When no type is known and the old Takeout version hasn't been
  // checked, keep restaurant names.
  const typed = stays.some((s) => typeof names.get(s.id)?.food === 'boolean');
  const places = stays.flatMap((s): VisitedPlace[] => {
    const info = names.get(s.id);
    const name = info?.name || s.name;
    if (typed ? !info?.food : !name) return [];
    const address = info?.address || s.address;
    const [street, city] = splitAddress(address);
    return [{ key: s.id, name, street, city, address, lat: s.lat, lng: s.lng, visits: s.visits, last_visit: dayOf(s.last) }];
  });
  places.sort((a, b) => b.visits - a.visits || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return { places, unresolved: unnamed(stays, names).length };
}
