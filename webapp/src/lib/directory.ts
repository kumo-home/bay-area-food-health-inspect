import uFuzzy from '@leeoniya/ufuzzy';
import url from '../data/places.json?url';
import { getDirectory } from './api';
import { BRANDS, RENAMED } from './brands';
import { core, coreWords, isWord, sound, spell } from './gloss';
import type { Shop } from './types';

/**
 * 搜索栏边打边提示用的店名和地址。整份在浏览器里比对，打字时什么都不外发。
 * 它只负责提示：点开后一律现查官方记录。
 *
 * 每一条都是“一个店名 + 一个地址”，所以多对多不用专门存：
 * 一个地址有几家店，按楼归在一起；一个店名有几个地址，按店名归在一起。
 */
export interface Entry {
  shop: Shop;
  /** 只留字母和数字的店名，HAI DI LAO 和 Haidilao 才对得上 */
  tight: string;
  /** 每个词前面有一个空格，用来从词头比对 */
  words: string;
  place: string;
  street: Street | null;
  building: string;
  brand: string;
  /** 店名里的中日韩文字，汉字一律换成简体 */
  han: string;
  /** 同一家店的别的名字 */
  also: string[];
}

export type Tip =
  | { kind: 'shop'; shop: Shop }
  /** 几家店合成的一行，点开再选 */
  | { kind: 'group'; by: 'address' | 'name'; key: string; title: string; city: string; shops: Shop[] };

// ---------- 地址写法，和 server/finder.py 的 street() 一致 ----------

const SUFFIX: Record<string, string> = { STREET: 'ST', STR: 'ST', AVENUE: 'AV', AVE: 'AV', ROAD: 'RD', BOULEVARD: 'BL', BLVD: 'BL', BLV: 'BL', DRIVE: 'DR', LANE: 'LN', COURT: 'CT', PLACE: 'PL', PARKWAY: 'PKWY', PKY: 'PKWY', PY: 'PKWY', EXPRESSWAY: 'EX', EXPWY: 'EX', EXPY: 'EX', EXP: 'EX', HIGHWAY: 'HWY', HY: 'HWY', CIRCLE: 'CIR', CR: 'CIR', CI: 'CIR', SQUARE: 'SQ', TERRACE: 'TER', PLAZA: 'PZ', PLZ: 'PZ', WAY: 'WY', CENTER: 'CTR', ALLEY: 'AL', ALY: 'AL' };
const SUFFIXES = new Set(Object.values(SUFFIX));
const LONG_SUFFIXES = Object.keys(SUFFIX);
const WAYS: Record<string, string> = { NORTH: 'N', SOUTH: 'S', EAST: 'E', WEST: 'W' };
const WAY = new Set(Object.values(WAYS));
const ORDINALS: Record<string, string> = Object.fromEntries('FIRST SECOND THIRD FOURTH FIFTH SIXTH SEVENTH EIGHTH NINTH TENTH ELEVENTH TWELFTH'.split(' ').map((w, i) => [w, `${i + 1}${['ST', 'ND', 'RD'][i] ?? 'TH'}`]));

export interface Street { number: string; way: string; core: string; suffix: string; rest: string }

/** 几万个店名里绝大多数只有英文，不用去重音，也不用找汉字 */
const PLAIN = /^[\x20-\x7e]*$/;
const split = (text: string) => (PLAIN.test(text) ? text.replace(/['`]/g, '') : text.normalize('NFD').replace(/[\p{M}'’`]/gu, '')).toUpperCase().match(/[A-Z0-9]+/g) ?? [];

/** 同一条公路，县里写 STATE ROUTE 1，地图写 CA-1 或 Highway 1 */
const ROUTE = /^(\s*\d+[A-Z]?\s+)(?:CA|SR|STATE (?:ROUTE|RTE|HIGHWAY|HWY)|HIGHWAY|HWY|ROUTE|RTE)[\s-]*(\d{1,3})\b/;

export function street(address: string): Street | null {
  const text = address.toUpperCase().replace(/(#|\b(STE|SUITE|UNIT|SPC|SPACE|BLDG|KIOSK|RM|FL)\b).*$/, '').replace(/^(\s*\d+)\s*-\s*\d+\b/, '$1').replace(ROUTE, '$1HWY $2');
  const m = /^\s*0*(\d+)[A-Z]?\s+(.*)$/.exec(text);
  let words = m ? split(m[2]!).map((w) => ORDINALS[w] ?? w.replace(/^0+(?=\d)/, '')).map((w) => SUFFIX[w] ?? WAYS[w] ?? w) : [];
  if (!m || !words.length) return null;
  let way = '';
  if (words.length > 1 && WAY.has(words[0]!) && !SUFFIXES.has(words[1]!)) [way, words] = [words[0]!, words.slice(1)];
  if (words.length > 1 && words[0] === 'THE') words = words.slice(1);
  const at = words.findIndex((w, i) => i > 0 && SUFFIXES.has(w));
  const end = at < 0 ? words.length : at;
  return { number: m[1]!, way, core: words.slice(0, end).join(''), suffix: words[end] ?? '', rest: words.slice(end + 1).join('') };
}

/** 地址还没打完也能比：后缀和城市可以只打了一半 */
function onStreet(typed: Street, e: Entry): boolean {
  if (!e.shop.address.includes(typed.number)) return false; // 先看门牌号，不用把几万个地址都拆开
  const s = e.street;
  if (!s || s.number !== typed.number || (typed.way && s.way && typed.way !== s.way) || (typed.suffix && s.suffix && typed.suffix !== s.suffix)) return false;
  const city = e.shop.city.replace(/[^a-z]/gi, '').toUpperCase();
  const cityFits = (part: string) => !part || city.startsWith(part) || part.startsWith(city);
  if (WAY.has(typed.core) && !typed.suffix && s.way === typed.core) return true; // 只打到方向
  if (typed.core === s.core) return cityFits(typed.rest);
  if (typed.suffix) return false;
  if (s.core.startsWith(typed.core)) return true;
  const rest = typed.core.startsWith(s.core) ? typed.core.slice(s.core.length) : '';
  return !!rest && (LONG_SUFFIXES.some((x) => x.startsWith(rest)) || cityFits(rest));
}

// ---------- 建索引 ----------

/** 中文名 -> 英文名（快可立 -> QUICKLY），和繁体 -> 简体。都随 places.json 来 */
let aliases: [han: string, ...names: string[]][] = [];
let simple = new Map<string, string>();

/** 简体字 -> 拼音 */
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
    // STARBUCKS COFFEE #20170 和 MC DONALD'S-1060 后面是分店号
    this.brand = (/#|\d$/.test(name) ? split(name.replace(/#.*$/, '').replace(/[\s-]+\d+$/, '')).join('') : '') || this.tight || name;
    this.han = also.length || !PLAIN.test(name) ? [name, ...also].map(cjk).join(' ').trim() : '';
    this.also = also.length ? also.map((x) => split(x).join('')) : NO_NAMES;
  }
  /** 只有门牌号对上的才用得到，用到再拆 */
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

/** 几千家一批地整理，中间让出来，这时打字和拖地图不会卡住 */
async function build<T>(rows: T[], one: (row: T) => Entry): Promise<Entry[]> {
  const out: Entry[] = [];
  for (let i = 0; i < rows.length; i += BATCH) {
    if (i) await new Promise((next) => setTimeout(next));
    for (const row of rows.slice(i, i + BATCH)) out.push(one(row));
  }
  return out;
}
const BATCH = 1500;

/** tools/build_places.py 写的：地图数据里的招牌名。这两个县没有名单，其余的县只有名单里对不上名字的 */
type Row = [name: string, address: string, city: string, zip: string, lat: number, lng: number, sign?: number, ...also: string[]];
type LocalFile = { release: string; trad: string; aliases: string[][]; pinyin: Record<string, string> } & Record<string, Row[]>;

const parts = new Map<string, Promise<Entry[]>>();
function part(key: string, load: () => Promise<Entry[]>): Promise<Entry[]> {
  let p = parts.get(key);
  if (!p) {
    p = load();
    parts.set(key, p);
    p.catch(() => parts.delete(key)); // 下次打开搜索栏再试
  }
  return p;
}

/** loading：还有没下载完的。missing：有的没取到 */
export type Loaded = 'loading' | 'ready' | 'missing';

/** 哪个县先到就先用哪个；取不到的县只是没有提示，现查不受影响 */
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
      const r = await fetch(url);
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

// ---------- 提示 ----------

export type Point = [lng: number, lat: number];

function away(s: Shop, from: Point | null): number {
  if (!from || s.lat == null || s.lng == null) return Infinity;
  return Math.hypot((s.lng - from[0]) * Math.cos((from[1] * Math.PI) / 180), s.lat - from[1]);
}

const unit = (address: string) => /(?:#|\b(?:STE|SUITE|UNIT|SPC|SPACE)\b\.?)\s*#?\s*([A-Z]?-?\d+[A-Z]?|[A-Z])\b/i.exec(address)?.[1]?.replace('-', '').toUpperCase();
/** 两边都写了单元号，而且不一样 */
export function otherUnit(a: string, b: string): boolean {
  const [x, y] = [unit(a), unit(b)];
  return !!x && !!y && x !== y;
}

/** 相距约 500 米以内 */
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

/** 同一地址的同名登记（换过许可证）只提示最近检查过的那一条，全部登记用现查看 */
export function distinct(list: Entry[], from: Point | null): Shop[] {
  return [...groupBy(list, (e) => `${e.building}|${e.brand}`).values()]
    .map((same) => same.reduce((a, b) => (b.shop.last > a.shop.last ? b : a)).shop)
    .map((shop) => ({ shop, d: away(shop, from) })).sort((a, b) => Number(a.shop.sign === 3) - Number(b.shop.sign === 3) || a.d - b.d || a.shop.name.localeCompare(b.shop.name)).map((x) => x.shop);
}

const fuzzy = new uFuzzy({ intraMode: 1, interLft: 1 });
const names = new WeakMap<Entry[], string[]>();
/** filter 只是粗筛，会从词中间对上（esme 对上 investments），info 才按词头核对。短词还要差不多长，不然 saam 会对上 samaritan */
function fuzzyIn(list: string[], word: string): Set<number> {
  const rough = fuzzy.filter(list, word);
  const found = rough?.length ? fuzzy.info(rough, list, word).idx : [];
  return new Set(word.length > 5 ? found : found.filter((i) => list[i]!.split(' ').some((w) => w[0] === word[0] && Math.abs(w.length - word.length) < 2 && fuzzy.filter([w], word)?.length)));
}

/** 越小越像；-1 是不匹配。每按一键要比几万家，所以要找的字先拼好 */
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
    // 几个词连着写的更像：Bagel Cafe 先列 TS BAGEL CAFE，再列 BAGEL STREET CAFE
    return words.length < 2 || e.words.includes(run) ? 2 : 2.5;
  };
}

/** 中文名：先看招牌上的，再看同名店的英文名 */
function rankHan(e: Entry, han: string, words: string[], names: string[]): number {
  if (!words.every((w) => e.words.includes(' ' + w) || e.place.includes(' ' + w))) return -1;
  if (e.han.includes(han)) return e.han === han ? 0 : 1;
  return names.some((n) => isBrand(e.brand, n) || e.also.some((x) => isBrand(x, n))) ? 1 : -1;
}
/** 没有招牌数据：猜英文名。拼音整个对上，或每一段都有一种写法在店名里 */
function guessed(entries: Entry[], han: string, words: string[]): { e: Entry; r: number }[] {
  const name = core(han);
  // 只剩地名（天津水饺 -> 天津），就要连种类一起对上
  const place = name !== han && isWord(name);
  const whole = place ? '' : sound(name, pinyin);
  const pieces = spell(place ? han : name, pinyin).map((alts) => alts.map((a) => ({ a, at: ' ' + a })));
  const letters = pieces.reduce((n, alts) => n + Math.max(...alts.map((x) => x.a.length)), 0);
  return entries.flatMap((e) => {
    if (e.shop.sign === 1 || !words.every((w) => e.words.includes(' ' + w) || e.place.includes(' ' + w))) return [];
    if (whole.length >= 5 && e.tight.startsWith(whole)) return [{ e, r: 1 }];
    // TIAN JIN 分开写，所以长的写法也从连起来的店名里找；短的要是单独的词
    const has = ({ a, at }: { a: string; at: string }) => (a.length >= 5 ? e.tight.includes(a) : (e.words + ' ').includes(at + ' '));
    return pieces.length > 1 && letters >= 6 && pieces.every((alts) => alts.some(has)) ? [{ e, r: 3 }] : [];
  });
}

/** 和 tools/build_places.py 一致。手工补的品牌名是核对过的，短一点也可以按开头比 */
const isBrand = (shop: string, name: string) => shop === name || (name.length >= (KNOWN.has(name) ? 5 : 8) && shop.startsWith(name));
const KNOWN = new Set(BRANDS.flatMap(([, ...names]) => names));

/** 中文名对应的英文名。补的品牌从头打起才算，不然“咖啡”会带出所有咖啡连锁 */
const english = (han: string) => [...aliases.filter(([k]) => k.includes(han)), ...BRANDS.filter(([k]) => k.startsWith(han))].flatMap(([, ...n]) => n);

/** 搜的是改名后的品牌：找旧名的登记。新名字后面还可以写街名或城市 */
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

/** 店名 -> 几个地址。最像的店名列出最近的几家，其余店名各一行 */
function byName(entries: Entry[], text: string, from: Point | null, max: number, exact = false): Tip[] {
  const words = split(text);
  const tight = words.join('');
  const han = cjk(text);
  if (han ? han.length < 2 : tight.length < 2) return [];
  const called = han ? english(han) : [];
  // 名字和县里一样的（sign 1）只是来补中文名的，平时用县里的那一条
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
    // 四姐川湘 -> 四姐。只剩地名（台湾小吃 -> 台湾）就太宽了
    if (name !== han && !isWord(name)) {
      const got = new Set(hits.map((x) => x.e));
      const short = aliases.filter(([k]) => k === name).flatMap(([, ...n]) => n);
      hits.push(...entries.filter((e) => !got.has(e)).map((e) => ({ e, r: rankHan(e, name, words, short) })).filter((x) => x.r >= 0).map((x) => ({ e: x.e, r: x.r + 1 })));
    }
    if (!hits.length) hits = guessed(entries, han, words);
  }
  if (!han && !exact && !hits.length) {
    // 多打了几个词：Taste Good Beijing Cuisine 登记成 TASTE GOOD
    const main = coreWords(words).join('');
    if (main !== tight && main.length >= 6) hits = entries.flatMap((e) => (e.shop.sign !== 1 && e.tight.startsWith(main) ? [{ e, r: 2 }] : []));
    if (!hits.length) hits = entries.flatMap((e) => (e.shop.sign !== 1 && e.tight.length >= 8 && words.length > 2 && tight.startsWith(e.tight) ? [{ e, r: 3 }] : []));
  }
  // 地图上没有确认还在营业的名字，比别的都更像时才列
  const sure = Math.min(...hits.filter((x) => x.e.shop.sign !== 4).map((x) => x.r));
  hits = hits.filter((x) => x.e.shop.sign !== 4 || x.r < sure);
  if (han) {
    // 县里的那一条已经在了，就不再列地图上的同一家
    const listed = new Set(hits.filter((x) => !x.e.shop.sign).map((x) => x.e.building));
    hits = hits.filter((x) => x.e.shop.sign !== 1 || !listed.has(x.e.building));
  }
  if (!han && !exact && !hits.length && tight.length >= 4) {
    // 打错一个字母
    let list = names.get(entries);
    if (!list) names.set(entries, list = entries.map((e) => e.words.toLowerCase()));
    const sets = words.map((w) => fuzzyIn(list, w.toLowerCase()));
    hits = entries.flatMap((e, i) => (sets.every((s) => s.has(i)) ? [{ e, r: 4 }] : []));
  }
  const best = new Map<Entry, number>(hits.map((x) => [x.e, x.r]));
  const groups = groupBy(hits.map((x) => x.e), (e) => e.brand);
  // STARBUCKS COFFEE、STARBUCKS AT … 并进 STARBUCKS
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

/** 地址 -> 几家店 */
function byAddress(entries: Entry[], text: string, from: Point | null, max: number): Tip[] {
  const typed = street(text.split(',')[0]!);
  if (!typed) return [];
  const city = split(text.split(',')[1] ?? '').join('');
  let hits = entries.filter((e) => onStreet(typed, e) && e.shop.sign !== 1 && (!city || e.shop.city.replace(/[^a-z]/gi, '').toUpperCase().startsWith(city)));
  // 县里有登记的楼，按县里的列；地图上的招牌名只在县里没有时才列
  const listed = new Set(hits.filter((e) => !e.shop.sign).map((e) => e.building));
  hits = hits.filter((e) => !e.shop.sign || !listed.has(e.building));
  const merged: { key: string; list: Entry[] }[] = [];
  for (const [key, list] of groupBy(hits, (e) => e.building)) {
    // 同一栋楼有时登记成两个城市（Valley Fair 有的写 San Jose，有的写 Santa Clara）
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
  // “7 Leaves”“99 Ranch”像门牌，其实是店名
  return places.length ? places : byName(entries, text, from, max, exact);
}

/** 现查时一起列出：品牌改名前的登记，和地图上叫这个名字、县里却没有同名登记的店 */
export function signs(entries: Entry[], text: string, from: Point | null, max = 8): Shop[] {
  const tips = suggest(entries.filter((e) => e.shop.sign && e.shop.sign > 1), text, from, max, true);
  const old = formerly(entries, text);
  const mapped = tips.flatMap((x) => (x.kind === 'shop' ? [x.shop] : x.by === 'name' ? x.shops : [])).filter((s) => !s.now);
  return [...distinct(old.map((x) => x.e), from).map((s) => ({ ...s, now: old[0]!.now })), ...new Set(mapped)].slice(0, max);
}
