import * as region from '#region';
import uFuzzy from '@leeoniya/ufuzzy';
import { getDirectory } from './api';
import { BRANDS, RENAMED } from './brands';
import { core, coreWords, isWord, sound, spell } from './gloss';
import type { Shop } from './types';

/**
 * Match names and addresses locally as the user types. Only fetch official records after a
 * selection. Group name/address pairs by building or by chain.
 */
export interface Entry {
  shop: Shop;
  /** Strip spaces and punctuation so HAI DI LAO matches Haidilao. */
  tight: string;
  /** Each word is prefixed with a space for head-word matching */
  words: string;
  place: string;
  street: Street | null;
  building: string;
  brand: string;
  /** Replace all Chinese, Japanese, and Korean characters in restaurant names with simplified Chinese. */
  han: string;
  /** Other names for the same restaurant */
  also: string[];
}

export type Tip =
  | { kind: 'shop'; shop: Shop }
  /** A row of restaurants, click to select */
  | { kind: 'group'; by: 'address' | 'name'; key: string; title: string; city: string; shops: Shop[] };

// Address format matches server/finder.py's street() function.

const SUFFIX: Record<string, string> = { STREET: 'ST', STR: 'ST', AVENUE: 'AV', AVE: 'AV', ROAD: 'RD', BOULEVARD: 'BL', BLVD: 'BL', BLV: 'BL', DRIVE: 'DR', LANE: 'LN', COURT: 'CT', PLACE: 'PL', PARKWAY: 'PKWY', PKY: 'PKWY', PY: 'PKWY', EXPRESSWAY: 'EX', EXPWY: 'EX', EXPY: 'EX', EXP: 'EX', HIGHWAY: 'HWY', HY: 'HWY', CIRCLE: 'CIR', CR: 'CIR', CI: 'CIR', SQUARE: 'SQ', TERRACE: 'TER', PLAZA: 'PZ', PLZ: 'PZ', WAY: 'WY', CENTER: 'CTR', ALLEY: 'AL', ALY: 'AL' };
const SUFFIXES = new Set(Object.values(SUFFIX));
const LONG_SUFFIXES = Object.keys(SUFFIX);
const WAYS: Record<string, string> = { NORTH: 'N', SOUTH: 'S', EAST: 'E', WEST: 'W' };
const WAY = new Set(Object.values(WAYS));
const ORDINALS: Record<string, string> = Object.fromEntries('FIRST SECOND THIRD FOURTH FIFTH SIXTH SEVENTH EIGHTH NINTH TENTH ELEVENTH TWELFTH'.split(' ').map((w, i) => [w, `${i + 1}${['ST', 'ND', 'RD'][i] ?? 'TH'}`]));

export interface Street { number: string; way: string; core: string; suffix: string; rest: string }

/** Among tens of thousands of restaurant names, most are in English—no need to remove accents or find
 * Chinese characters. */
const PLAIN = /^[\x20-\x7e]*$/;
const split = (text: string) => (PLAIN.test(text) ? text.replace(/['`]/g, '') : text.normalize('NFD').replace(/[\p{M}'’`]/gu, '')).toUpperCase().match(/[A-Z0-9]+/g) ?? [];

/** Normalize highway names such as STATE ROUTE 1 and CA-1. */
const ROUTE = /^(\s*\d+[A-Z]?\s+)(?:CA|SR|STATE (?:ROUTE|RTE|HIGHWAY|HWY)|HIGHWAY|HWY|ROUTE|RTE)[\s-]*(\d{1,3})\b/;

const QUADRANTS: Record<string, string> = { NORTHEAST: 'NE', NORTHWEST: 'NW', SOUTHEAST: 'SE', SOUTHWEST: 'SW', NE: 'NE', NW: 'NW', SE: 'SE', SW: 'SW' };

/** quadrants: the direction may also be NE, NW, SE or SW and follow the street, as in NE 45th St and 9th Ave N */
export function street(address: string, quadrants = region.quadrants): Street | null {
  const wayOf = (w: string) => WAYS[w] ?? (quadrants ? QUADRANTS[w] : undefined);
  const isWay = (w: string | undefined) => !!w && (WAY.has(w) || (quadrants && w in QUADRANTS));
  const text = address.toUpperCase().replace(/(#|\b(STE|SUITE|UNIT|SPC|SPACE|BLDG|KIOSK|RM|FL)\b).*$/, '').replace(/^(\s*\d+)\s*-\s*\d+\b/, '$1').replace(ROUTE, '$1HWY $2');
  const m = /^\s*0*(\d+)[A-Z]?\s+(.*)$/.exec(text);
  let words = m ? split(m[2]!).map((w) => ORDINALS[w] ?? w.replace(/^0+(?=\d)/, '')).map((w) => SUFFIX[w] ?? wayOf(w) ?? w) : [];
  if (!m || !words.length) return null;
  let way = '';
  if (words.length > 1 && isWay(words[0]) && !SUFFIXES.has(words[1]!)) [way, words] = [words[0]!, words.slice(1)];
  if (words.length > 1 && words[0] === 'THE') words = words.slice(1);
  const at = words.findIndex((w, i) => i > 0 && SUFFIXES.has(w));
  const after = quadrants && !way ? (at >= 0 ? at + 1 : words.length > 1 ? words.length - 1 : -1) : -1;
  if (isWay(words[after])) [way] = words.splice(after, 1) as [string];
  const end = at < 0 ? words.length : at;
  return { number: m[1]!, way, core: words.slice(0, end).join(''), suffix: words[end] ?? '', rest: words.slice(end + 1).join('') };
}

/** Addresses not finished yet can still be compared: suffixes and cities might be half-filled. */
function onStreet(typed: Street, e: Entry): boolean {
  if (!e.shop.address.includes(typed.number)) return false; // First check the street number, don't unpack tens of thousands of addresses
  const s = e.street;
  if (!s || s.number !== typed.number || (typed.way && s.way && typed.way !== s.way) || (typed.suffix && s.suffix && typed.suffix !== s.suffix)) return false;
  const city = e.shop.city.replace(/[^a-z]/gi, '').toUpperCase();
  const cityFits = (part: string) => !part || city.startsWith(part) || part.startsWith(city);
  if (WAY.has(typed.core) && !typed.suffix && s.way === typed.core) return true; // Only go to the direction
  if (typed.core === s.core) return cityFits(typed.rest);
  if (typed.suffix) return false;
  if (s.core.startsWith(typed.core)) return true;
  const rest = typed.core.startsWith(s.core) ? typed.core.slice(s.core.length) : '';
  return !!rest && (LONG_SUFFIXES.some((x) => x.startsWith(rest)) || cityFits(rest));
}

// Creating indexes for faster lookup: county, restaurant, violation, visit count, street number,
// placard, and inspection date.

/** Chinese name -> English name (Kuai Keli -> QUICKLY), and traditional -> simplified. Both come with
 * places.json */
let aliases: [han: string, ...names: string[]][] = [];
let simple = new Map<string, string>();

/** Convert simplified Chinese to pinyin. */
let pinyin = new Map<string, string>();

export function setWords(trad: string, list: string[][], sounds: Record<string, string> = {}): void {
  const all = [...trad];
  simple = new Map(all.flatMap((c, i) => (i % 2 ? [] : [[c, all[i + 1]!] as const])));
  aliases = list as typeof aliases;
  pinyin = new Map(Object.entries(sounds).flatMap(([s, chars]) => [...chars].map((c) => [c, s] as const)));
}

const CJK = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]+/g;
export const hasCjk = (text: string) => text.search(CJK) >= 0;
const cjk = (text: string) => [...(text.match(CJK) ?? []).join('')].map((c) => simple.get(c) ?? c).join('');

const NO_NAMES: string[] = [];

class Listed implements Entry {
  tight: string;
  words: string;
  place: string;
  brand: string;
  han: string;
  also: string[];
  private parsed: Street | null | undefined = undefined;

  constructor(public shop: Shop, also: string[]) {
    const { name, address, city } = shop;
    const words = split(name);
    this.tight = words.join('');
    this.words = ' ' + words.join(' ');
    this.place = ' ' + split(`${address} ${city}`).join(' ');
    // STARBUCKS COFFEE #20170 and MC DONALD'S-1060 are followed by store numbers
    this.brand = (/#|\d$/.test(name) ? split(name.replace(/#.*$/, '').replace(/[\s-]+\d+$/, '')).join('') : '') || this.tight || name;
    this.han = also.length || !PLAIN.test(name) ? [name, ...also].map(cjk).join(' ').trim() : '';
    this.also = also.length ? also.map((x) => split(x).join('')) : NO_NAMES;
  }
  /** Only use when street number matches; use it, then break it down. */
  get street(): Street | null {
    return this.parsed === undefined ? (this.parsed = street(this.shop.address)) : this.parsed;
  }
  get building(): string {
    const s = this.street;
    const { address, city } = this.shop;
    return s ? [s.number, s.way, s.core, city.toUpperCase()].join('|') : `${address}|${city}`.toUpperCase();
  }
}
export const toEntry = (shop: Shop, also: string[] = NO_NAMES): Entry => new Listed(shop, also);

/** Batch process thousands at a time with spacing, so typing and dragging map won't lag. */
async function build<T>(rows: T[], one: (row: T) => Entry): Promise<Entry[]> {
  const out: Entry[] = [];
  for (let i = 0; i < rows.length; i += BATCH) {
    if (i) await new Promise((next) => setTimeout(next));
    for (const row of rows.slice(i, i + BATCH)) out.push(one(row));
  }
  return out;
}
const BATCH = 1500;

/** tools/build_places.py: Generates placard names from map data. Two counties have no lists; others
 * have mismatched names in their lists. */
type Row = [name: string, address: string, city: string, zip: string, lat: number, lng: number, sign?: number, ...also: string[]];
type LocalFile = { release: string; trad: string; aliases: string[][]; pinyin: Record<string, string> } & Record<string, Row[]>;

const parts = new Map<string, Promise<Entry[]>>();
function part(key: string, load: () => Promise<Entry[]>): Promise<Entry[]> {
  let p = parts.get(key);
  if (!p) {
    p = load();
    parts.set(key, p);
    p.catch(() => parts.delete(key)); // Try again after opening the search bar
  }
  return p;
}

/** loading: still downloading. missing: some not retrieved */
export type Loaded = 'loading' | 'ready' | 'missing';

/** Use the county that arrives first; if a county is unavailable, just no notice—current checks are
 * unaffected. */
export function loadDirectory(counties: string[], local: boolean, onMore: (all: Entry[], state: Loaded) => void): () => void {
  let live = true;
  let all: Entry[] = [];
  let left = counties.length + Number(local);
  let lost = false;
  const got = (more: Entry[]) => {
    if (!live) return;
    if (more.length) all = [...all, ...more];
    left--;
    onMore(all, left ? 'loading' : lost ? 'missing' : 'ready');
  };
  const add = (p: Promise<Entry[]>) => void p.then(got, () => {
    lost = true;
    got([]);
  });
  for (const county of counties) {
    add(part(county, async () => build((await getDirectory(county)).rows, ([id, name, address, city, zip, lat, lng, last]) => toEntry({ id, county, name, address, city, zip, lat, lng, last }))));
  }
  if (local) {
    add(part('local', async () => {
      const r = await fetch(region.placesUrl);
      if (!r.ok) throw new Error(String(r.status));
      const file = (await r.json()) as LocalFile;
      const { release: _, trad, aliases: list, pinyin: sounds, ...counties } = file;
      setWords(trad, list, sounds);
      const rows = Object.entries(counties as Record<string, Row[]>).flatMap(([county, list]) => list.map((row) => ({ county, row })));
      return build(rows, ({ county, row: [name, address, city, zip, lat, lng, sign, ...also] }) => toEntry({ id: '', county, name, address, city, zip, lat, lng, last: '', sign }, also));
    }));
  }
  return () => { live = false; };
}

// Suggestions

export type Point = [lng: number, lat: number];

function away(s: Shop, from: Point | null): number {
  if (!from || s.lat == null || s.lng == null) return Infinity;
  return Math.hypot((s.lng - from[0]) * Math.cos((from[1] * Math.PI) / 180), s.lat - from[1]);
}

const unit = (address: string) => /(?:#|\b(?:STE|SUITE|UNIT|SPC|SPACE)\b\.?)\s*#?\s*([A-Z]?-?\d+[A-Z]?|[A-Z])\b/i.exec(address)?.[1]?.replace('-', '').toUpperCase();
/** Both sides have the unit number, and they differ. */
export function otherUnit(a: string, b: string): boolean {
  const [x, y] = [unit(a), unit(b)];
  return !!x && !!y && x !== y;
}

/** Within about 500 meters */
const close = (a: Shop, b: Shop) => away(a, b.lat == null || b.lng == null ? null : [b.lng, b.lat]) < 0.0045;

const groupBy = (list: Entry[], key: (e: Entry) => string) => {
  const out = new Map<string, Entry[]>();
  for (const e of list) {
    const k = key(e);
    const old = out.get(k);
    if (old) old.push(e);
    else out.set(k, [e]);
  }
  return out;
};

/** For duplicate registrations suggest the most recently inspected permit. Live search shows all permits. */
export function distinct(list: Entry[], from: Point | null): Shop[] {
  return [...groupBy(list, (e) => `${e.building}|${e.brand}`).values()]
    .map((same) => same.reduce((a, b) => (b.shop.last > a.shop.last ? b : a)).shop)
    .map((shop) => ({ shop, d: away(shop, from) })).sort((a, b) => Number(a.shop.sign === 3) - Number(b.shop.sign === 3) || a.d - b.d || a.shop.name.localeCompare(b.shop.name)).map((x) => x.shop);
}

const fuzzy = new uFuzzy({ intraMode: 1, interLft: 1 });
const names = new WeakMap<Entry[], string[]>();
/** filter is a loose match, matching within words (e.g., esme matches investments); info checks only
 * word beginnings. Short words must be nearly the same length, otherwise saam matches samaritan. */
function fuzzyIn(list: string[], word: string): Set<number> {
  const rough = fuzzy.filter(list, word);
  const found = rough?.length ? fuzzy.info(rough, list, word).idx : [];
  return new Set(word.length > 5 ? found : found.filter((i) => list[i]!.split(' ').some((w) => w[0] === word[0] && Math.abs(w.length - word.length) < 2 && fuzzy.filter([w], word)?.length)));
}

/** Smaller is better; -1 means no match. Each click checks against millions, so build the search term first. */
function ranker(tight: string, words: string[]): (e: Entry) => number {
  const starts = words.map((w) => ({ w, at: ' ' + w, long: w.length >= 5 }));
  const run = ` ${words.join(' ')}`;
  return (e) => {
    if (e.tight === tight || e.brand === tight) return 0;
    if (e.tight.startsWith(tight)) return 1;
    if (e.also.length && e.also.some((x) => x.startsWith(tight))) return 1;
    let inPlace = 0;
    for (const { w, at, long } of starts) {
      if (e.words.includes(at) || (long && e.tight.startsWith(w))) continue;
      if (!e.place.includes(at)) return -1;
      inPlace++;
    }
    if (inPlace) return inPlace === words.length ? -1 : 3;
    // Several words together sound like: Bagel Cafe listed as TS BAGEL CAFE, then BAGEL STREET CAFE
    return words.length < 2 || e.words.includes(run) ? 2 : 2.5;
  };
}

/** Check the placard first, then the English name of similar-named stores. */
function rankHan(e: Entry, han: string, words: string[], names: string[]): number {
  if (!words.every((w) => e.words.includes(' ' + w) || e.place.includes(' ' + w))) return -1;
  if (e.han.includes(han)) return e.han === han ? 0 : 1;
  return names.some((n) => isBrand(e.brand, n) || e.also.some((x) => isBrand(x, n))) ? 1 : -1;
}
/** No placard data: guess English name. Match pinyin exactly, or each segment has a version in the
 * restaurant name. */
function guessed(entries: Entry[], han: string, words: string[]): { e: Entry; r: number }[] {
  const name = core(han);
  // Only left with place names (e.g., Tianjin Jiao -> Tianjin), must match both place and type.
  const place = name !== han && isWord(name);
  const whole = place ? '' : sound(name, pinyin);
  const pieces = spell(place ? han : name, pinyin).map((alts) => alts.map((a) => ({ a, at: ' ' + a })));
  const letters = pieces.reduce((n, alts) => n + Math.max(...alts.map((x) => x.a.length)), 0);
  return entries.flatMap((e) => {
    if (e.shop.sign === 1 || !words.every((w) => e.words.includes(' ' + w) || e.place.includes(' ' + w))) return [];
    if (whole.length >= 5 && e.tight.startsWith(whole)) return [{ e, r: 1 }];
    // TIAN JIN split out, so longer forms are pulled from concatenated restaurant names; short forms are
    // standalone words.
    const has = ({ a, at }: { a: string; at: string }) => (a.length >= 5 ? e.tight.includes(a) : (e.words + ' ').includes(at + ' '));
    return pieces.length > 1 && letters >= 6 && pieces.every((alts) => alts.some(has)) ? [{ e, r: 3 }] : [];
  });
}

/** Consistent with tools/build_places.py. Manually added brand names have been verified; shorter names
 * can be matched by prefix. */
const isBrand = (shop: string, name: string) => shop === name || (name.length >= (KNOWN.has(name) ? 5 : 8) && shop.startsWith(name));
const KNOWN = new Set(BRANDS.flatMap(([, ...names]) => names));

/** English name for Chinese terms. Populate brand data from scratch to avoid 'coffee' triggering all
 * coffee chains. */
const english = (han: string) => [...aliases.filter(([k]) => k.includes(han)), ...BRANDS.filter(([k]) => k.startsWith(han))].flatMap(([, ...n]) => n);

/** Search for the renamed brand: look up the old name's record. After the new name, you can add street
 * number or city. */
function formerly(entries: Entry[], text: string): { e: Entry; now: string }[] {
  const words = split(text);
  const tight = words.join('');
  return RENAMED.flatMap(({ now, was }) => {
    const name = split(now);
    const full = name.every((w, i) => words[i] === w);
    if (!full && !(tight.length >= name.join('').length - 2 && name.join('').startsWith(tight))) return [];
    const rest = full ? words.slice(name.length) : [];
    return entries.filter((e) => e.shop.sign !== 1 && e.tight.startsWith(was) && rest.every((w) => e.place.includes(' ' + w))).map((e) => ({ e, now }));
  });
}

const NEAREST = 3;

/** Store name -> several addresses. Suggest closest matches, others one per line. */
function byName(entries: Entry[], text: string, from: Point | null, max: number, exact = false): Tip[] {
  const words = split(text);
  const tight = words.join('');
  const han = cjk(text);
  if (han ? han.length < 2 : tight.length < 2) return [];
  const called = han ? english(han) : [];
  // Names matching the county (sign 1) are only for Chinese name fallback; normally use the county record.
  const rank = ranker(tight, words);
  let hits: { e: Entry; r: number }[] = [];
  for (const e of entries) {
    const r = han ? rankHan(e, han, words, called) : e.shop.sign === 1 ? -1 : rank(e);
    if (r >= 0) hits.push({ e, r });
  }
  const old = han ? [] : formerly(entries, text);
  if (old.length) {
    const got = new Set(hits.map((x) => x.e));
    hits.push(...old.filter((x) => !got.has(x.e)).map(({ e }) => ({ e, r: 1 })));
  }
  if (han) {
    const name = core(han);
    // Si Jie Chuang Xiang -> Si Jie. Only keeping place names (Taiwan snack -> Taiwan) is too broad
    if (name !== han && !isWord(name)) {
      const got = new Set(hits.map((x) => x.e));
      const short = aliases.filter(([k]) => k === name).flatMap(([, ...n]) => n);
      hits.push(...entries.filter((e) => !got.has(e)).map((e) => ({ e, r: rankHan(e, name, words, short) })).filter((x) => x.r >= 0).map((x) => ({ e: x.e, r: x.r + 1 })));
    }
    if (!hits.length) hits = guessed(entries, han, words);
  }
  if (!han && !exact && !hits.length) {
    // Added extra words: TASTE GOOD BEIJING CUISINE registered as TASTE GOOD
    const main = coreWords(words).join('');
    if (main !== tight && main.length >= 6) hits = entries.flatMap((e) => (e.shop.sign !== 1 && e.tight.startsWith(main) ? [{ e, r: 2 }] : []));
    if (!hits.length) hits = entries.flatMap((e) => (e.shop.sign !== 1 && e.tight.length >= 8 && words.length > 2 && tight.startsWith(e.tight) ? [{ e, r: 3 }] : []));
  }
  // Only list restaurant names with unconfirmed operations if they're the most likely to still be open.
  const sure = Math.min(...hits.filter((x) => x.e.shop.sign !== 4).map((x) => x.r));
  hits = hits.filter((x) => x.e.shop.sign !== 4 || x.r < sure);
  if (han) {
    // The county's entry is in, so no need to list the same restaurant on the map.
    const listed = new Set(hits.filter((x) => !x.e.shop.sign).map((x) => x.e.building));
    hits = hits.filter((x) => x.e.shop.sign !== 1 || !listed.has(x.e.building));
  }
  if (!han && !exact && !hits.length && tight.length >= 4) {
    // Typo in one letter
    let list = names.get(entries);
    if (!list) names.set(entries, list = entries.map((e) => e.words.toLowerCase()));
    const sets = words.map((w) => fuzzyIn(list, w.toLowerCase()));
    hits = entries.flatMap((e, i) => (sets.every((s) => s.has(i)) ? [{ e, r: 4 }] : []));
  }
  const best = new Map<Entry, number>(hits.map((x) => [x.e, x.r]));
  const groups = groupBy(hits.map((x) => x.e), (e) => e.brand);
  // STARBUCKS COFFEE, STARBUCKS AT … AND FORWARD TO STARBUCKS
  const chains = [...groups].filter(([k, v]) => k.length >= 6 && (k === tight || v.length >= 3)).map(([k]) => k).sort((a, b) => a.length - b.length);
  for (const [k, v] of groups) {
    const chain = chains.find((c) => c !== k && k.startsWith(c) && groups.has(c));
    if (!chain) continue;
    groups.get(chain)!.push(...v);
    groups.delete(k);
  }
  const ranked = [...groups].map(([key, list]) => {
    const shops = distinct(list, from);
    return { key, shops, r: Math.min(...list.map((e) => best.get(e)!)), d: away(shops[0]!, from) };
  }).sort((a, b) => a.r - b.r || a.d - b.d || b.shops.length - a.shops.length);
  const out: Tip[] = [];
  ranked.forEach(({ key, shops }, i) => {
    if (out.length >= max) return;
    const open = i === 0 ? shops.slice(0, NEAREST) : shops.length === 1 ? shops : [];
    out.push(...open.map((shop) => ({ kind: 'shop' as const, shop })));
    if (shops.length > open.length) out.push({ kind: 'group', by: 'name', key, title: shops[0]!.name.replace(/\s*#.*$/, ''), city: '', shops });
  });
  if (!old.length) return out.slice(0, max);
  const now = new Map(old.map((x) => [x.e.shop, x.now]));
  const mark = (s: Shop): Shop => (now.has(s) ? { ...s, now: now.get(s)! } : s);
  return out.slice(0, max).map((x) => (x.kind === 'shop' ? { ...x, shop: mark(x.shop) } : { ...x, shops: x.shops.map(mark) }));
}

/** Address -> Number of restaurants */
function byAddress(entries: Entry[], text: string, from: Point | null, max: number): Tip[] {
  const typed = street(text.split(',')[0]!);
  if (!typed) return [];
  const city = split(text.split(',')[1] ?? '').join('');
  let hits = entries.filter((e) => onStreet(typed, e) && e.shop.sign !== 1 && (!city || e.shop.city.replace(/[^a-z]/gi, '').toUpperCase().startsWith(city)));
  // Listed buildings by county; placard names only appear if not listed at the county level
  const listed = new Set(hits.filter((e) => !e.shop.sign).map((e) => e.building));
  hits = hits.filter((e) => !e.shop.sign || !listed.has(e.building));
  const merged: { key: string; list: Entry[] }[] = [];
  for (const [key, list] of groupBy(hits, (e) => e.building)) {
    // Same building sometimes listed under two cities (e.g., Valley Fair listed as San Jose or Santa Clara)
    const same = merged.find((b) => b.key.slice(0, b.key.lastIndexOf('|')) === key.slice(0, key.lastIndexOf('|')) && close(b.list[0]!.shop, list[0]!.shop));
    if (same) same.list.push(...list);
    else merged.push({ key, list: [...list] });
  }
  const buildings = merged.map(({ key, list }) => ({ key, shops: distinct(list, from) }))
    .sort((a, b) => away(a.shops[0]!, from) - away(b.shops[0]!, from));
  const out: Tip[] = [];
  for (const { key, shops } of buildings) {
    if (shops.length <= (buildings.length === 1 ? 4 : 1)) out.push(...shops.map((shop) => ({ kind: 'shop' as const, shop })));
    else out.push({ kind: 'group', by: 'address', key, title: shops[0]!.address.replace(/\s*(#|\b(STE|SUITE|UNIT)\b).*$/i, ''), city: shops[0]!.city, shops });
  }
  return out.slice(0, max);
}

export function suggest(entries: Entry[], text: string, from: Point | null, max = 6, exact = false): Tip[] {
  const places = !hasCjk(text) && /^\s*\d+[a-z]?\s+[a-z\d]/i.test(text) ? byAddress(entries, text, from, max) : [];
  // “7 Leaves” and “99 Ranch” look like street numbers, but are actually restaurant names.
  return places.length ? places : byName(entries, text, from, max, exact);
}

/** List alongside: the registration before brand name change, and restaurants on the map with that
 * name, but no matching registration in the county. */
export function signs(entries: Entry[], text: string, from: Point | null, max = 8): Shop[] {
  const tips = suggest(entries.filter((e) => e.shop.sign && e.shop.sign > 1), text, from, max, true);
  const old = formerly(entries, text);
  const mapped = tips.flatMap((x) => (x.kind === 'shop' ? [x.shop] : x.by === 'name' ? x.shops : [])).filter((s) => !s.now);
  return [...distinct(old.map((x) => x.e), from).map((s) => ({ ...s, now: old[0]!.now })), ...new Set(mapped)].slice(0, max);
}
