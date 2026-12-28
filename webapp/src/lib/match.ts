/** Let users choose nearby registered restaurants for each Timeline stop. Compare coordinates locally
 * without sending them to Google or the server. In a sample of 69 restaurants the first result was
 * often wrong. */
import * as region from '#region';
import { distinct, type Entry } from './directory';
import { readable } from './places';
import { dayOf, type Stay, toResult } from './timeline';
import type { ImportResult, PlaceName, Shop, VisitedPlace } from './types';

/** Start within 100 m, which covered 59 of 69 examples. A 200 m radius roughly doubled the choices for
 * a few extra matches. */
export const REACH = 100;
export const WIDE = 200;
/** Cell side length (in degrees). Must be wider than WIDE so adjacent nine cells are visible:
 * approximately 220 meters east-west. */
const CELL = 0.0025;
const M = 111_320;

export interface Option { shop: Shop; meters: number }
export type Grid = ReadonlyMap<string, Entry[]>;

/** Restaurants often list individually in warehouse records. */
const STORAGE = /\bstorage\b/i;
/** Supermarkets, gas stations, schools, cinemas have food registrations, but aren't typically for
 * eating. Just move to the back, don't remove. */
const ERRAND = new RegExp(`\\b(${[
  'costco', 'club demonstration', 'safeway', 'target', 'wal-?mart', 'lucky', 'food ?maxx', 'foods ?co', 'save ?mart', 'smart & final', 'grocery outlet', "trader joe'?s?", 'whole foods', 'sprouts', 'nob hill foods', "raley'?s", '99 ranch', 'ranch 99', 'h ?mart',
  'walgreens?', 'cvs', 'rite aid', 'pharmacy', 'dollar (tree|general)', 'ross dress', 'marshalls', 't\\.?j\\.? ?maxx', 'home ?goods', 'world market', 'bevmo', 'total wine', 'best buy', 'home depot', "lowe'?s", 'office depot', 'staples', 'barnes & noble', 'petco', 'petsmart', "michael'?s stores?",
  '7[ -]?eleven', 'smoke shop', 'circle k', 'chevron', 'valero', 'arco', 'gas(oline)?', 'fuel', 'petroleum', 'mini ?mart', 'food ?mart', 'liquors?', 'super ?markets?', 'grocery', 'groceries', 'produce', 'micro ?market', 'vending', 'commissary', 'warehouse', 'wholesale',
  'school', 'elementary', 'preschool', 'head start', 'day ?care', 'child ?care', "children'?s cent(er|re)", 'montessori', 'university', 'hospital', 'medical', 'convalescent', 'assisted living', 'nursing', 'church', 'temple', 'cinemas?', 'cinemark', 'theat(er|re)s?', 'fitness', 'ymca', 'community center', 'hotel', 'motel', 'marriott', 'hilton', 'hyatt',
].join('|')})\\b`, 'i');
export const isErrand = (s: Shop) => ERRAND.test(s.name);
/** Closest decent restaurant location (in meters) — real-world test of 217 sites leaves 163, with 65
 * out of 66 restaurants present. */
const LIKELY = 40;

const cell = (degrees: number) => Math.floor(degrees / CELL);
const metersTo = (lat: number, lng: number, s: Shop) => (s.lat == null || s.lng == null ? Infinity : Math.hypot((s.lng - lng) * Math.cos((lat * Math.PI) / 180), s.lat - lat) * M);

/** Index restaurants by grid cell to avoid scanning the entire directory for each visit. */
export function toGrid(entries: Entry[]): Grid {
  const grid = new Map<string, Entry[]>();
  for (const e of entries) {
    const { lat, lng, sign } = e.shop;
    if (!lat || !lng || sign === 1 || STORAGE.test(e.shop.name)) continue; // sign 1 just adds Chinese name for the same restaurant in the county
    const key = `${cell(lat)},${cell(lng)}`;
    const old = grid.get(key);
    if (old) old.push(e);
    else grid.set(key, [e]);
  }
  return grid;
}

const tier = ({ shop, meters }: Option) => (meters > REACH ? 4 : 0) + (isErrand(shop) ? 2 : 0) + (shop.sign ? 1 : 0);
/** Within 100m, prioritize stores; otherwise, list by county registration first, then by placard names
 * in map data. Keep only the most recent inspection for same-name stores at the same address. */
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
/** For each location, group restaurants within a radius, counting one per circle from near to far. */
export type Nearby = ReadonlyMap<string, Option[]>;
export const nearby = (stays: Stay[], grid: Grid): Nearby => new Map(stays.map((s) => [s.id, optionsAt(grid, s, WIDE)]));
export const isLikely = (options: Option[]) => options.some((o) => o.meters <= LIKELY && !isErrand(o.shop));
export const metersFrom = (s: Pick<Stay, 'lat' | 'lng'>, shop: Shop) => (s.lat === null || s.lng === null ? Infinity : metersTo(s.lat, s.lng, shop));

// User selections

/** reg: restaurants in the map data have no official ID; users later select one from the registered
 * establishments */
export interface Chosen extends Shop { reg?: string }
/** place ID -> selected restaurant. Empty means 'not a restaurant'; missing means not reviewed. No
 * visit times or counts. */
export type Choices = Readonly<Record<string, Chosen[]>>;

export const shopKey = (s: Shop) => s.id || `${s.name}|${s.address}|${s.city}`;

/** Stuff saved might be old or corrupted; ignore mismatches. */
export function readChoices(raw: unknown): Choices {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const fine = (s: any) => s && typeof s === 'object' && ['id', 'county', 'name', 'address', 'city', 'zip'].every((k) => typeof s[k] === 'string');
  return Object.fromEntries(Object.entries(raw).filter(([, list]) => Array.isArray(list) && list.every(fine)));
}

export interface Groups {
  /** Not yet verified */
  todo: Stay[];
  /** Already selected or ignored */
  done: Stay[];
  /** No restaurants nearby */
  none: Stay[];
}

export function groupStays(stays: Stay[], names: ReadonlyMap<string, PlaceName>, choices: Choices, near: Nearby): Groups {
  const out: Groups = { todo: [], done: [], none: [] };
  for (const s of stays) {
    if (choices[s.id]) out.done.push(s);
    else if (!s.name && !names.has(s.id)) {
      const options = near.get(s.id) ?? [];
      // Favorited restaurants are found by name, and locations may be off by several kilometers—distance is
      // not considered.
      (s.saved === undefined ? options.some((o) => o.meters <= REACH) : options.length > 0) ? out.todo.push(s) : out.none.push(s);
    }
  }
  for (const list of Object.values(out) as Stay[][]) list.sort((a, b) => b.last - a.last);
  return out;
}

// Time period

/** From first to most recent visit, with one every month, '2026-08' */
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

/** Monthly visit tracking: month -> most recent visit */
export type Calendar = ReadonlyMap<string, ReadonlyMap<string, number>>;
export const calendarOf = (stays: Stay[]): Calendar => new Map(stays.map((s) => {
  const seen = new Map<string, number>();
  for (const ms of s.times) {
    const month = dayOf(ms).slice(0, 7);
    seen.set(month, Math.max(ms, seen.get(month) ?? 0));
  }
  return [s.id, seen];
}));

/** Most recent visit timestamp; 0 if never visited */
export const lastIn = (calendar: Calendar, id: string, months: readonly string[]) => months.reduce((last, m) => Math.max(last, calendar.get(id)?.get(m) ?? 0), 0);

// Box: A container for grouping related data, e.g., a restaurant's health inspection history.

export interface Boxed { shop: Chosen; /** From which locations selected? */ from: string[] }
/** The restaurants selected in this import are ordered by selection order, with newly selected ones
 * appearing first. */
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

/** Click to add, click to remove. Return to unconfirmed when empty; not ignored. */
export function toggled(old: readonly Chosen[] | undefined, shop: Chosen): Chosen[] | null {
  const key = shopKey(shop);
  if (!old?.some((s) => shopKey(s) === key)) return [...(old ?? []), shop];
  const left = old.filter((s) => shopKey(s) !== key);
  return left.length ? left : null;
}

/** Select a restaurant, adding one with an existing name. If two locations point to the same
 * restaurant, merge them into one. */
export function withChoices(stays: Stay[], names: ReadonlyMap<string, PlaceName>, choices: Choices): ImportResult {
  const { places, unresolved } = toResult(stays.filter((s) => !choices[s.id]), names);
  const picked = new Map<string, { place: VisitedPlace; last: number }>();
  for (const s of stays) {
    for (const shop of choices[s.id] ?? []) {
      const key = shopKey(shop);
      const old = picked.get(key);
      const last = Math.max(s.last, old?.last ?? 0);
      const visits = s.visits + (old?.place.visits ?? 0);
      const address = [readable(shop.address), readable(shop.city), `${region.state} ${shop.zip}`.trim()].filter(Boolean).join(', ');
      picked.set(key, { last, place: { key, id: shop.reg || shop.id, name: shop.name, street: shop.address, city: shop.city, address, lat: shop.lat, lng: shop.lng, visits, last_visit: last ? dayOf(last) : '' } });
    }
  }
  const all = [...picked.values()].map((x) => x.place).concat(places.filter((p) => !picked.has(p.key)));
  return { places: all.sort((a, b) => b.visits - a.visits || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)), unresolved };
}

/** The next stop after this one that has no answer yet. At the end of the list it goes back to one
 * skipped earlier; null when nothing is left. */
export function nextOpen(list: readonly Stay[], id: string, choices: Choices): string | null {
  const at = list.findIndex((s) => s.id === id);
  return [...list.slice(at + 1), ...list.slice(0, Math.max(at, 0))].find((s) => !choices[s.id])?.id ?? null;
}
