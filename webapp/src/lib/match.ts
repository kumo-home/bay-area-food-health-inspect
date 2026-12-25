/** 时间线里的停留 -> 附近登记的店，由用户自己选。全在浏览器里算，坐标不外发，也不用 Google。
 *  不替用户认定：拿 69 家去过的餐厅试过，排第一的多半不对。 */
import { distinct, type Entry } from './directory';
import { readable } from './places';
import { dayOf, type Stay, toResult } from './timeline';
import type { ImportResult, PlaceName, Shop, VisitedPlace } from './types';

/** 先列这么远以内的（米）。69 家里有 59 家在内；放宽到 200 米会多几家，但选项多一倍 */
export const REACH = 100;
export const WIDE = 200;
/** 一格的边长（度）。要比 WIDE 大，这样看相邻九格就够：东西向约 220 米 */
const CELL = 0.0025;
const M = 111_320;

export interface Option { shop: Shop; meters: number }
export type Grid = ReadonlyMap<string, Entry[]>;

/** 商场里的店常给仓库单独登记一条 */
const STORAGE = /\bstorage\b/i;
/** 超市、加油站、学校、影院这类也有食品登记，但多半不是去吃饭。只往后排，不去掉 */
const ERRAND = new RegExp(`\\b(${[
  'costco', 'club demonstration', 'safeway', 'target', 'wal-?mart', 'lucky', 'food ?maxx', 'foods ?co', 'save ?mart', 'smart & final', 'grocery outlet', "trader joe'?s?", 'whole foods', 'sprouts', 'nob hill foods', "raley'?s", '99 ranch', 'ranch 99', 'h ?mart',
  'walgreens?', 'cvs', 'rite aid', 'pharmacy', 'dollar (tree|general)', 'ross dress', 'marshalls', 't\\.?j\\.? ?maxx', 'home ?goods', 'world market', 'bevmo', 'total wine', 'best buy', 'home depot', "lowe'?s", 'office depot', 'staples', 'barnes & noble', 'petco', 'petsmart', "michael'?s stores?",
  '7[ -]?eleven', 'smoke shop', 'circle k', 'chevron', 'valero', 'arco', 'gas(oline)?', 'fuel', 'petroleum', 'mini ?mart', 'food ?mart', 'liquors?', 'super ?markets?', 'grocery', 'groceries', 'produce', 'micro ?market', 'vending', 'commissary', 'warehouse', 'wholesale',
  'school', 'elementary', 'preschool', 'head start', 'day ?care', 'child ?care', "children'?s cent(er|re)", 'montessori', 'university', 'hospital', 'medical', 'convalescent', 'assisted living', 'nursing', 'church', 'temple', 'cinemas?', 'cinemark', 'theat(er|re)s?', 'fitness', 'ymca', 'community center', 'hotel', 'motel', 'marriott', 'hilton', 'hyatt',
].join('|')})\\b`, 'i');
export const isErrand = (s: Shop) => ERRAND.test(s.name);
/** 这么近有一家像样的餐饮店，才算“可能是餐厅”的地点（米）。实测 217 个地点剩 163 个，66 家餐厅里有 65 家在内 */
const LIKELY = 40;

const cell = (degrees: number) => Math.floor(degrees / CELL);
const metersTo = (lat: number, lng: number, s: Shop) => (s.lat == null || s.lng == null ? Infinity : Math.hypot((s.lng - lng) * Math.cos((lat * Math.PI) / 180), s.lat - lat) * M);

/** 几万家店先按格子放好，几百个地点就不用每个都比一遍 */
export function toGrid(entries: Entry[]): Grid {
  const grid = new Map<string, Entry[]>();
  for (const e of entries) {
    const { lat, lng, sign } = e.shop;
    if (!lat || !lng || sign === 1 || STORAGE.test(e.shop.name)) continue; // sign 1 只是给县里的同一家补中文名
    const key = `${cell(lat)},${cell(lng)}`;
    const old = grid.get(key);
    if (old) old.push(e);
    else grid.set(key, [e]);
  }
  return grid;
}

const tier = ({ shop, meters }: Option) => (meters > REACH ? 4 : 0) + (isErrand(shop) ? 2 : 0) + (shop.sign ? 1 : 0);
/** 100 米内的在前，超市这类在后；其余先列县里登记的，再列只在地图数据里有的招牌名（这样排第一的对得更多，选了也能直接查到）。
 *  同一地址的同名登记只留最近检查过的那一条 */
export function shopsNear(grid: Grid, lat: number, lng: number, reach = REACH): Option[] {
  const found: Entry[] = [];
  for (const dy of [-1, 0, 1]) {
    for (const dx of [-1, 0, 1]) {
      for (const e of grid.get(`${cell(lat) + dy},${cell(lng) + dx}`) ?? []) if (metersTo(lat, lng, e.shop) <= reach) found.push(e);
    }
  }
  return distinct(found, [lng, lat]).map((shop) => ({ shop, meters: metersTo(lat, lng, shop) })).sort((a, b) => tier(a) - tier(b) || a.meters - b.meters);
}

export const optionsAt = (grid: Grid, s: Stay, reach = REACH) => (s.lat === null || s.lng === null ? [] : shopsNear(grid, s.lat, s.lng, reach));
/** 每个地点附近的店，近到远圈一次算好 */
export type Nearby = ReadonlyMap<string, Option[]>;
export const nearby = (stays: Stay[], grid: Grid): Nearby => new Map(stays.map((s) => [s.id, optionsAt(grid, s, WIDE)]));
export const isLikely = (options: Option[]) => options.some((o) => o.meters <= LIKELY && !isErrand(o.shop));
export const metersFrom = (s: Pick<Stay, 'lat' | 'lng'>, shop: Shop) => (s.lat === null || s.lng === null ? Infinity : metersTo(s.lat, s.lng, shop));

// ---------- 用户的选择 ----------

/** reg：地图数据里的店没有官方编号，用户后来从登记门店里选定的那一家 */
export interface Chosen extends Shop { reg?: string }
/** place ID -> 选的店。空的是“不是餐厅”，没有这一项是还没看过。不含到访时间和次数 */
export type Choices = Readonly<Record<string, Chosen[]>>;

export const shopKey = (s: Shop) => s.id || `${s.name}|${s.address}|${s.city}`;

/** 存起来的东西可能是旧版写的，或被改坏了，对不上的就不要 */
export function readChoices(raw: unknown): Choices {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const fine = (s: any) => s && typeof s === 'object' && ['id', 'county', 'name', 'address', 'city', 'zip'].every((k) => typeof s[k] === 'string');
  return Object.fromEntries(Object.entries(raw).filter(([, list]) => Array.isArray(list) && list.every(fine)));
}

export interface Groups {
  /** 还没确认的 */
  todo: Stay[];
  /** 已经选过或忽略的 */
  done: Stay[];
  /** 附近没有店的 */
  none: Stay[];
}

export function groupStays(stays: Stay[], names: ReadonlyMap<string, PlaceName>, choices: Choices, near: Nearby): Groups {
  const out: Groups = { todo: [], done: [], none: [] };
  for (const s of stays) {
    if (choices[s.id]) out.done.push(s);
    else if (!s.name && !names.has(s.id)) {
      const options = near.get(s.id) ?? [];
      // 收藏的店是按店名找的，位置可能差几公里，不看远近
      (s.saved === undefined ? options.some((o) => o.meters <= REACH) : options.length > 0) ? out.todo.push(s) : out.none.push(s);
    }
  }
  for (const list of Object.values(out) as Stay[][]) list.sort((a, b) => b.last - a.last);
  return out;
}

// ---------- 时间段 ----------

/** 从第一次到最近一次停留，中间每个月都有，'2026-08' */
export function monthsOf(stays: Stay[]): string[] {
  const seen = stays.flatMap((s) => s.times);
  if (!seen.length) return [];
  const [first, last] = [seen.reduce((a, b) => Math.min(a, b)), seen.reduce((a, b) => Math.max(a, b))].map((ms) => dayOf(ms).slice(0, 7)) as [string, string];
  const out = [first];
  while (out.at(-1)! < last) {
    const [y, m] = out.at(-1)!.split('-').map(Number) as [number, number];
    out.push(m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`);
  }
  return out;
}

/** 每个地点在哪几个月去过：month -> 那个月最近一次 */
export type Calendar = ReadonlyMap<string, ReadonlyMap<string, number>>;
export const calendarOf = (stays: Stay[]): Calendar => new Map(stays.map((s) => {
  const seen = new Map<string, number>();
  for (const ms of s.times) {
    const month = dayOf(ms).slice(0, 7);
    seen.set(month, Math.max(ms, seen.get(month) ?? 0));
  }
  return [s.id, seen];
}));

/** 这几个月里最近一次去的时间，没去过是 0 */
export const lastIn = (calendar: Calendar, id: string, months: readonly string[]) => months.reduce((last, m) => Math.max(last, calendar.get(id)?.get(m) ?? 0), 0);

// ---------- 盒子 ----------

export interface Boxed { shop: Chosen; /** 从哪几个地点选的 */ from: string[] }
/** 这次导入的地点里选了的店，刚选的在前 */
export function boxOf(stays: Stay[], choices: Choices): Boxed[] {
  const here = new Set(stays.map((s) => s.id));
  const out = new Map<string, Boxed>();
  for (const [id, shops] of Object.entries(choices).reverse()) {
    if (!here.has(id)) continue;
    for (const shop of [...shops].reverse()) {
      const old = out.get(shopKey(shop));
      if (old) old.from.push(id);
      else out.set(shopKey(shop), { shop, from: [id] });
    }
  }
  return [...out.values()];
}

/** 点一下放进去，再点一下拿出来。拿空了就回到还没确认，不算忽略 */
export function toggled(old: readonly Chosen[] | undefined, shop: Chosen): Chosen[] | null {
  const key = shopKey(shop);
  if (!old?.some((s) => shopKey(s) === key)) return [...(old ?? []), shop];
  const left = old.filter((s) => shopKey(s) !== key);
  return left.length ? left : null;
}

/** 选好的店，加上本来就有店名的地点。两个地点选了同一家店就合成一条 */
export function withChoices(stays: Stay[], names: ReadonlyMap<string, PlaceName>, choices: Choices): ImportResult {
  const { places, unresolved } = toResult(stays.filter((s) => !choices[s.id]), names);
  const picked = new Map<string, { place: VisitedPlace; last: number }>();
  for (const s of stays) {
    for (const shop of choices[s.id] ?? []) {
      const key = shopKey(shop);
      const old = picked.get(key);
      const last = Math.max(s.last, old?.last ?? 0);
      const visits = s.visits + (old?.place.visits ?? 0);
      const address = [readable(shop.address), readable(shop.city), `CA ${shop.zip}`.trim()].filter(Boolean).join(', ');
      picked.set(key, { last, place: { key, id: shop.reg || shop.id, name: shop.name, street: shop.address, city: shop.city, address, lat: shop.lat, lng: shop.lng, visits, last_visit: last ? dayOf(last) : '' } });
    }
  }
  const all = [...picked.values()].map((x) => x.place).concat(places.filter((p) => !picked.has(p.key)));
  return { places: all.sort((a, b) => b.visits - a.visits || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)), unresolved };
}
