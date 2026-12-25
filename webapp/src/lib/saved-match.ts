/** 收藏里的店 -> 县里登记的店。收藏自带店名，所以先比店名，位置只用来分辨分店。全在浏览器里算，不发请求。
 *  位置是从链接里的编号换算的，大约三成会偏 1 到 8 公里，单凭位置不能认店。 */
import { distinct, type Entry, hasCjk, street, suggest, toEntry, type Tip } from './directory';
import { coreWords } from './gloss';
import { type Grid, isErrand, metersFrom, type Option, shopKey, shopsNear } from './match';
import type { Stay } from './timeline';
import type { Shop } from './types';

/** 这么近又同名，就是同一家分店（米） */
const SAME = 250;
/** 位置最多会偏这么多（米），再远的一定是别的分店，不列 */
const OFF = 12_000;
/** 名字只有一部分一样时，要在这么近才算像（米） */
const CLOSE = 300;
/** 名字都对不上时，列出这么近的登记（米） */
const HERE = 60;
/** 位置对不上、同名的只有一家时，这个名字开头的店不能超过这么多家，不然多半是连锁店的别的分店 */
const RARE = 3;
const LISTED = 12;

export interface SavedMatch {
  options: Option[];
  /** 店名一样，而且没有别的分店会弄混，可以直接放进盒子 */
  sure: Shop | null;
  /** 有店名像的。没有的话，列出来的只是同一个位置登记的店 */
  named: boolean;
}

const words = (text: string) => toEntry({ name: text, address: '', city: '' } as Shop).words.trim().split(' ').filter(Boolean);
const tight = (text: string) => words(text).join('');
const BRANCH = /\s*(?:[(（[].*?[)）\]]|\s[-–—|@·•]\s.*$|[|｜].*$)/g;

/** 去掉括号、“- 分店名”，拆开中英文：“好一方烩面Henan Braised Noodle” -> 两个名字 */
export function nameForms(name: string): string[] {
  const base = name.replace(BRANCH, ' ').trim() || name;
  const latin = hasCjk(base) ? base.replace(/[^\x20-\u024f]+/g, ' ').trim() : '';
  const han = hasCjk(base) ? base.replace(/[\x20-\u024f]+/g, ' ').trim() : '';
  return [...new Set([name, base, latin, han])].filter((x) => x.length > 1 && (hasCjk(x) || tight(x).length > 1));
}

export interface Names { entries: Entry[]; exact: ReadonlyMap<string, Entry[]>; core: ReadonlyMap<string, Entry[]>; cities: readonly string[]; /** 排好序的店名，用来数同一个开头的有几家 */ sorted: readonly string[] }

/** 几万个店名先整理一遍，几百个收藏就不用每个都从头比 */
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
    if (e.shop.sign === 1) continue; // 只是给县里的同一家补中文名
    const city = tight(e.shop.city);
    if (city) cities.add(city);
    const keys = new Set([e.tight, e.brand]);
    // HEYTEA SUNNYVALE 和 HEYTEA (Sunnyvale) 是同一个名字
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

  // 店名后面写了城市的，先看那个城市的分店
  const whole = tight(title);
  const city = cities.find((c) => c.length > 3 && whole.endsWith(c) && whole.length > c.length + 1);
  const inCity = (o: Option) => !!city && tight(o.shop.city) === city;
  const keys = new Set(forms.map(tight).filter(Boolean));
  if (city) for (const k of [...keys]) if (k.endsWith(city) && k.length > city.length + 1) keys.add(k.slice(0, -city.length));
  const listed = (map: ReadonlyMap<string, Entry[]>, ks: Iterable<string>) => {
    const all = distinct([...new Set([...ks].flatMap((k) => map.get(k) ?? []))], from).map(option).filter(reachable);
    // 县里已经有同一家了，地图数据里的那一条就不用再列
    return all.filter((o) => !o.shop.sign || !all.some((x) => !x.shop.sign && apart(x.shop, o.shop) < SAME));
  };

  const same = listed(exact, keys);
  // Fish. 登记成 FISH RESTAURANT：种类词不一样，要很近才算
  const alike = listed(core, new Set(forms.map((f) => coreWords(words(f)).join('')).filter(Boolean))).filter((o) => o.meters <= SAME);

  const at = s.address ? street(s.address) : null;
  const sameStreet = (o: Option) => {
    const b = at && street(o.shop.address);
    return !!b && at.number === b.number && at.core === b.core;
  };
  const only = (list: Option[]) => (list.length === 1 ? list[0]!.shop : null);
  const here = (list: Option[]) => list.filter((o) => !o.shop.sign && (at ? sameStreet(o) : o.meters <= SAME));
  // 旁边有一字不差的，就不看只有主要的词一样的（Z & Y Restaurant 旁边有 Z & Y Bistro）
  const near = here(same).length ? here(same) : here(alike);
  const branch = same.filter(inCity);
  // Burma 2 的 2 是店名的一部分，不能当成编号去掉以后再数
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
  // 店名里多写或少写了几个词：Evvia Estiatorio 登记成 EVVIA
  const starts = forms.map((f) => coreWords(words(f))[0] ?? '').filter((w) => w.length > 3);
  add(around.filter((o) => starts.some((w) => coreWords(words(o.shop.name))[0] === w)), () => 1);
  const named = found.size > 0;
  // 登记名完全不同的，只能从同一个位置找
  add(around.filter((o) => o.meters <= HERE && !isErrand(o.shop)).slice(0, 3), () => 4);
  return { options: [...found.values()].sort((a, b) => a.tier - b.tier || a.o.meters - b.o.meters).map((x) => x.o).slice(0, LISTED), sure: null, named };
}

const apart = (a: Shop, b: Shop) => (a.lat === null || a.lng === null ? Infinity : metersFrom({ lat: a.lat, lng: a.lng }, b));
