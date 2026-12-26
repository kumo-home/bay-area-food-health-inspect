import { describe, expect, it } from 'vitest';
import { toEntry } from './directory';
import { groupStays, toGrid, withChoices } from './match';
import { matchSaved, nameForms, toNames } from './saved-match';
import type { Stay } from './timeline';
import type { Shop } from './types';

const HERE = [37.3, -121.9] as const;
/** So many meters north */
const north = (meters: number) => HERE[0] + meters / 111_320;
let n = 0;
const shop = (name: string, meters = 0, more: Partial<Shop> = {}): Shop => ({ id: `scc:${++n}`, county: 'santa_clara', name, address: `${n} MAIN ST`, city: 'SAN JOSE', zip: '95129', lat: north(meters), lng: HERE[1], last: '2026-05', ...more });
const stay = (saved: string, more: Partial<Stay> = {}): Stay => ({ id: `id:${saved}`, lat: HERE[0], lng: HERE[1], name: '', address: '', visits: 0, last: 0, times: [], saved, ...more });
const match = (shops: Shop[], s: Stay | string) => {
  const entries = shops.map((x) => toEntry(x));
  return matchSaved(toNames(entries), toGrid(entries), typeof s === 'string' ? stay(s) : s);
};

describe('收藏的店名', () => {
  it('去掉分店名，拆开中英文', () => {
    expect(nameForms('HEYTEA (Cupertino)')).toContain('HEYTEA');
    expect(nameForms('Taiwan Porridge - Cupertino')).toContain('Taiwan Porridge');
    expect(nameForms('好一方烩面Henan Braised Noodle')).toEqual(expect.arrayContaining(['好一方烩面', 'Henan Braised Noodle']));
  });
});

describe('直接认定', () => {
  it('同名又在旁边', () => {
    const [a, b] = [shop('KOI PALACE'), shop('KOI PALACE', 4000)];
    expect(match([a, b], 'Koi Palace').sure).toBe(a);
  });
  it('位置偏了几公里，但这个名字只有一家', () => {
    const a = shop('BURMA 2', 2000);
    expect(match([a, shop('PIZZA')], 'Burma 2').sure).toBe(a);
  });
  it('店名里写了城市，就是那个城市的分店', () => {
    const [a, b] = [shop('HEYTEA CUPERTINO', 3000, { city: 'CUPERTINO' }), shop('HEYTEA', 5000)];
    expect(match([a, b], 'HEYTEA (Cupertino)').sure).toBe(a);
  });
  it('种类词不一样的，要很近', () => {
    const a = shop('FISH RESTAURANT', 20);
    expect(match([a], 'Fish.').sure).toBe(a);
    expect(match([{ ...a, lat: north(3000) }], 'Fish.').sure).toBeNull();
  });
});

describe('容易弄混的', () => {
  it('旁边有名字更像的，就用更像的', () => {
    const a = shop('Z & Y RESTAURANT', 100);
    expect(match([a, shop('Z & Y BISTRO', 10)], 'Z & Y Restaurant').sure).toBe(a);
  });
  it('店名末尾的数字不是分店编号', () => {
    const a = shop('BURMA 2', 2000);
    expect(match([a, ...['BURMA CAFE', 'BURMA SUPERSTAR', 'BURMA LOVE', 'BURMA BITES'].map((x) => shop(x, 900))], 'Burma 2').sure).toBe(a);
  });
  it('连锁店只有一家没写编号，也不认定', () => {
    expect(match([shop('PEETS COFFEE', 2000), ...[1, 2, 3, 4].map((i) => shop(`PEETS COFFEE #${i}`, 20_000))], 'Peets Coffee').sure).toBeNull();
  });
});

describe('让用户选', () => {
  it('位置偏了，又有好几家同名的', () => {
    const [a, b] = [shop('IN-N-OUT BURGER #1', 5000), shop('IN-N-OUT BURGER #2', 3000)];
    const m = match([a, b], 'In-N-Out Burger');
    expect(m).toMatchObject({ sure: null, named: true });
    expect(m.options.map((o) => o.shop)).toEqual([b, a]);
  });
  it('只在地图数据里有的招牌名，不直接认定', () => {
    expect(match([shop('Noodle House', 5, { id: '', sign: 2 })], 'Noodle House')).toMatchObject({ sure: null, named: true });
  });
  it('太远的同名店是别的分店，不列', () => {
    expect(match([shop('KOI PALACE', 40_000)], 'Koi Palace')).toEqual({ options: [], sure: null, named: false });
  });
  it('名字都对不上，只列同一个位置的店，超市不列', () => {
    const a = shop('OLD COMPANY LLC', 10);
    const m = match([a, shop('SAFEWAY', 5), shop('FAR CAFE', 90)], 'Totally Different');
    expect(m).toMatchObject({ sure: null, named: false });
    expect(m.options.map((o) => o.shop)).toEqual([a]);
  });
  it('星标地点有地址，街道对不上就不认定', () => {
    const a = shop('NOODLE', 0, { address: '9 OAK ST' });
    expect(match([a], stay('Noodle', { address: '12 Main St, San Jose, CA' })).sure).toBeNull();
    expect(match([a], stay('Noodle', { address: '9 Oak St, San Jose, CA' })).sure).toBe(a);
  });
  it('不知道位置的，只列不认定', () => {
    const a = shop('NOODLE');
    expect(match([a], stay('Noodle', { lat: null, lng: null }))).toMatchObject({ sure: null, named: true, options: [{ shop: a }] });
  });
});

describe('和时间线共用的部分', () => {
  it('有选项就算待选，不看远近；没有次数和日期', () => {
    const a = shop('NOODLE', 5000);
    const s = stay('Noodle');
    expect(groupStays([s], new Map(), {}, new Map([[s.id, [{ shop: a, meters: 5000 }]]])).todo).toEqual([s]);
    expect(groupStays([s], new Map(), {}, new Map()).none).toEqual([s]);
    expect(withChoices([s], new Map(), { [s.id]: [a] }).places).toMatchObject([{ name: 'NOODLE', visits: 0, last_visit: '' }]);
  });
});
