/** Store in favorites → store registered in county. Favorites include store name, so compare names
 * first; location is only for distinguishing branches. Calculated entirely in browser, no requests.
 * Location is derived from link ID, roughly 30% off by 1–8 km; can't identify stores by location
 * alone. */
import { distinct, type Entry, hasCjk, street, suggest, toEntry, type Tip } from './directory';
import { coreWords } from './gloss';
import { type Grid, isErrand, metersFrom, type Option, shopKey, shopsNear } from './match';
import type { Stay } from './timeline';
import type { Shop } from './types';

/** So close and same name, same restaurant (mi) */
const SAME = 250;
/** Position may deviate by at most this amount (meters); anything farther is definitely a different
 * branch, not included. */
const OFF = 12_000;
/** When names are only partially similar, consider them a match only if the difference is less than a
 * certain threshold (in meters) */
const CLOSE = 300;
/** When names don't match, list nearby registrations (meters) */
const HERE = 60;
/** Locations don't match; if only one restaurant has the same name, the count under that name shouldn't
 * exceed that—otherwise, it's likely a different branch of a chain. */
const RARE = 3;
const LISTED = 12;

export interface SavedMatch {
  options: Option[];
  /** Accept an exact name only when no other branch could be confused with it. */
  sure: Shop | null;
  /** Matches store name. If not, lists only stores at the same location. */
  named: boolean;
}

const words = (text: string) => toEntry({ name: text, address: '', city: '' } as Shop).words.trim().split(' ').filter(Boolean);
const tight = (text: string) => words(text).join('');
const BRANCH = /\s*(?:[(（[].*?[)）\]]|\s[-–—|@·•]\s.*$|[|｜].*$)/g;

/** Remove parentheses and 'Branch name' labels. Split Chinese and English names: 'Good One Noodle Henan
 * Braised Noodle' */
export function nameForms(name: string): string[] {
  const base = name.replace(BRANCH, ' ').trim() || name;
  const latin = hasCjk(base) ? base.replace(/[^\x20-\u024f]+/g, ' ').trim() : '';
  const han = hasCjk(base) ? base.replace(/[\x20-\u024f]+/g, ' ').trim() : '';
  return [...new Set([name, base, latin, han])].filter((x) => x.length > 1 && (hasCjk(x) || tight(x).length > 1));
}

export interface Names { entries: Entry[]; exact: ReadonlyMap<string, Entry[]>; core: ReadonlyMap<string, Entry[]>; cities: readonly string[]; /** Sorted restaurant names to count how many start with the same prefix */ sorted: readonly string[] }

/** Go through tens of thousands of restaurant names first, then only compare a few hundred saved matches. */
export function toNames(entries: Entry[]): Names {
  const exact = new Map<string, Entry[]>();
  const core = new Map<string, Entry[]>();
  const cities = new Set<string>();
  const put = (map: Map<string, Entry[]>, key: string, e: Entry) => {
    const old = map.get(key);
    if (!old) map.set(key, [e]);
    else if (old.at(-1) !== e) old.push(e);
  };
  for (const e of entries) {
    if (e.shop.sign === 1) continue; // Just add Chinese name to the same restaurant in the same county
    const city = tight(e.shop.city);
    if (city) cities.add(city);
    const keys = new Set([e.tight, e.brand]);
    // "HEYTEA SUNNYVALE" and "HEYTEA (Sunnyvale)" refer to the same restaurant.
    if (city && e.tight.endsWith(city) && e.tight.length > city.length + 2) keys.add(e.tight.slice(0, -city.length));
    for (const k of keys) if (k) put(exact, k, e);
    const main = coreWords(e.words.trim().split(' ')).join('');
    if (main) put(core, main, e);
  }
  return { entries, exact, core, cities: [...cities].sort((a, b) => b.length - a.length), sorted: entries.filter((e) => !e.shop.sign).map((e) => e.tight).sort() };
}

function family(sorted: readonly string[], start: string): number {
  let from = 0;
  let to = sorted.length;
  while (from < to) {
    const mid = (from + to) >> 1;
    if (sorted[mid]! < start) from = mid + 1;
    else to = mid;
  }
  let n = 0;
  while (n <= RARE && sorted[from + n]?.startsWith(start)) n++;
  return n;
}

const flat = (tips: Tip[]) => tips.flatMap((x) => (x.kind === 'shop' ? [x.shop] : x.shops));

export function matchSaved({ entries, exact, core, cities, sorted }: Names, grid: Grid, s: Stay): SavedMatch {
  const title = s.saved ?? '';
  const forms = nameForms(title);
  const from: [number, number] | null = s.lat === null || s.lng === null ? null : [s.lng, s.lat];
  const option = (shop: Shop): Option => ({ shop, meters: metersFrom(s, shop) });
  const reachable = (o: Option) => !from || o.meters <= OFF || o.shop.lat === null;

  // After the restaurant name, if a city is listed, check its branch locations first.
  const whole = tight(title);
  const city = cities.find((c) => c.length > 3 && whole.endsWith(c) && whole.length > c.length + 1);
  const inCity = (o: Option) => !!city && tight(o.shop.city) === city;
  const keys = new Set(forms.map(tight).filter(Boolean));
  if (city) for (const k of [...keys]) if (k.endsWith(city) && k.length > city.length + 1) keys.add(k.slice(0, -city.length));
  const listed = (map: ReadonlyMap<string, Entry[]>, ks: Iterable<string>) => {
    const all = distinct([...new Set([...ks].flatMap((k) => map.get(k) ?? []))], from).map(option).filter(reachable);
    // Already exists in the county, so don't list it again in the map data.
    return all.filter((o) => !o.shop.sign || !all.some((x) => !x.shop.sign && apart(x.shop, o.shop) < SAME));
  };

  const same = listed(exact, keys);
  // Fish. Register as FISH RESTAURANT: different word types don't count unless they're very similar.
  const alike = listed(core, new Set(forms.map((f) => coreWords(words(f)).join('')).filter(Boolean))).filter((o) => o.meters <= SAME);

  const at = s.address ? street(s.address) : null;
  const sameStreet = (o: Option) => {
    const b = at && street(o.shop.address);
    return !!b && at.number === b.number && at.core === b.core;
  };
  const only = (list: Option[]) => (list.length === 1 ? list[0]!.shop : null);
  const here = (list: Option[]) => list.filter((o) => !o.shop.sign && (at ? sameStreet(o) : o.meters <= SAME));
  // Exactly matching nearby: don't just match main words (e.g., Z & Y Restaurant next to Z & Y Bistro)
  const near = here(same).length ? here(same) : here(alike);
  const branch = same.filter(inCity);
  // "Burma 2" is part of the restaurant name, not a number—don't remove it and then count.
  const rare = (shop: Shop) => { const e = toEntry(shop); return family(sorted, keys.has(e.tight) ? e.tight : e.brand) <= RARE; };
  const sure = near.length ? only(near)
    : at || !from ? null
      : only(branch) && !branch[0]!.shop.sign ? branch[0]!.shop
        : same.length === 1 && !same[0]!.shop.sign && rare(same[0]!.shop) ? same[0]!.shop : null;
  if (sure) return { options: [option(sure), ...same.filter((o) => o.shop !== sure)].slice(0, LISTED), sure, named: true };

  const found = new Map<string, { o: Option; tier: number }>();
  const add = (list: Option[], tier: (o: Option) => number) => { for (const o of list) if (!found.has(shopKey(o.shop))) found.set(shopKey(o.shop), { o, tier: tier(o) }); };
  add([...alike, ...same], (o) => (o.meters <= CLOSE || inCity(o) ? 0 : 2));
  for (const f of forms) add(flat(suggest(entries, f, from, 8)).map(option).filter(reachable), (o) => (o.meters <= CLOSE || inCity(o) ? 1 : 3));
  const around = from ? shopsNear(grid, from[1], from[0]) : [];
  // Store names have extra or missing words: 'Evvia Estiatorio' registered as 'EVVIA'
  const starts = forms.map((f) => coreWords(words(f))[0] ?? '').filter((w) => w.length > 3);
  add(around.filter((o) => starts.some((w) => coreWords(words(o.shop.name))[0] === w)), () => 1);
  const named = found.size > 0;
  // Same location only, even with different registered names
  add(around.filter((o) => o.meters <= HERE && !isErrand(o.shop)).slice(0, 3), () => 4);
  return { options: [...found.values()].sort((a, b) => a.tier - b.tier || a.o.meters - b.o.meters).map((x) => x.o).slice(0, LISTED), sure: null, named };
}

const apart = (a: Shop, b: Shop) => (a.lat === null || a.lng === null ? Infinity : metersFrom({ lat: a.lat, lng: a.lng }, b));
