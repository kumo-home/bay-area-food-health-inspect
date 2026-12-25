/** Google Maps 时间线在浏览器里解析：文件、到访时间、家和公司的位置都不会离开这个页面。
 *  规则和命令行工具 tools/timeline-restaurants/timeline_restaurants.py 一致，改一边要同时改另一边。 */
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
  /** 只有旧版 Takeout 自带店名和地址 */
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
  /** 每次停留开始的时间，用来按时间段挑。只在内存里 */
  times: number[];
  /** 收藏列表里的店名。时间线里的停留没有这一项 */
  saved?: string;
}

export interface StayRules { minMinutes: number; nearWork: number }

const MAX_FILE = 200 * 1024 * 1024;
/** 湾区大致范围：南到 Gilroy，北到 Santa Rosa / Napa，东到 Livermore / Tracy */
const BAY = { south: 36.95, north: 38.6, west: -123.1, east: -121.2 };
/** spare：位置不准时，边界外多留几度 */
export const inBay = (lat: number, lng: number, spare = 0) => lat >= BAY.south - spare && lat <= BAY.north + spare && lng >= BAY.west - spare && lng <= BAY.east + spare;

function parseTime(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number' || /^\d+$/.test(String(value))) return Number(value); // 旧版的 …TimestampMs
  let text = String(value);
  if (!/(Z|[+-]\d\d:?\d\d)$/i.test(text)) text += 'Z'; // 没写时区的按 UTC，不能按这台设备的时区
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

/** iPhone 和新版 Android：结构相同，只是字段名和坐标写法不同 */
function fromSegments(rows: Row[]): Visit[] {
  return rows.flatMap((s) => {
    const v = s?.visit;
    // 1 级是外面的商场或广场，0 级才是店本身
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

/** 旧版 Takeout 每月一个文件，可以一次选多个。onFile：开始读第几个 */
export async function readTimeline(files: File[], onFile?: (n: number) => void): Promise<Visit[]> {
  if (files.reduce((n, f) => n + f.size, 0) > MAX_FILE) throw new Error(t('文件超过 200 MB，太大了。', 'The file is over 200 MB, which is too large.'));
  const visits: Visit[] = [];
  for (const [n, f] of files.entries()) {
    onFile?.(n + 1);
    // 读完一个就只留下停留，不把所有原文件都放在内存里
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

/** 去掉家、公司和公司附近、停留太短、湾区以外的，再按地点汇总 */
export function selectStays(visits: Visit[], opts: StayRules): Stay[] {
  // 公司通常只有几个地点，却有几千次停留，去重后再比距离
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

/** 还不知道店名的地点。排过序，看不出去的先后 */
export const unnamed = (stays: Stay[], names: ReadonlyMap<string, PlaceName>) => stays.filter((s) => !s.name && !names.has(s.id)).map((s) => s.id).sort();

const localDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' });

/** 湾区的日期 */
export const dayOf = (ms: number) => localDay.format(ms);

export function toResult(stays: Stay[], names: ReadonlyMap<string, PlaceName>): ImportResult {
  // 知道类型时只留餐饮；全都不知道（旧版 Takeout 又没查过）时有店名的都留下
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
