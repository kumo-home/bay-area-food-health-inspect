import { describe, expect, it } from 'vitest';
import { toEntry } from './directory';
import { boxOf, calendarOf, type Choices, groupStays, isLikely, lastIn, monthsOf, nearby, nextOpen, readChoices, shopsNear, toggled, toGrid, withChoices } from './match';
import type { Stay } from './timeline';
import type { Shop } from './types';

const shop = (id: string, name: string, lat: number, lng: number, more: Partial<Shop> = {}): Shop => ({ id, county: 'santa_clara', name, address: `${id.replace(/\D/g, '') || 9} MAIN ST`, city: 'SAN JOSE', zip: '95129', lat, lng, last: '2026-05', ...more });
const stay = (id: string, lat: number | null, lng: number | null, visits = 1, name = ''): Stay => ({ id, lat, lng, name, address: '', visits, last: Date.parse('2026-11-06T07:30:00Z'), times: [Date.parse('2026-11-06T07:30:00Z')] });
const NOODLE = shop('scc:1', 'NOODLE', 37.3, -121.9);
const TEA = shop('scc:2', 'TEA', 37.3003, -121.9);
const none = new Map();

describe('附近的店', () => {
  const near = (list: Shop[], lat = 37.3, lng = -121.9, reach?: number) => shopsNear(toGrid(list.map((s) => toEntry(s))), lat, lng, reach).map((o) => o.shop.id || o.shop.name);
  it('近的在前，远的不列', () => {
    expect(near([shop('scc:3', 'FAR', 37.3015, -121.9), TEA, NOODLE])).toEqual(['scc:1', 'scc:2']);
    expect(near([shop('scc:3', 'FAR', 37.3015, -121.9), TEA, NOODLE], 37.3, -121.9, 200)).toEqual(['scc:1', 'scc:2', 'scc:3']);
  });
  it('四个方向 200 米内的都找得到，不管落在哪一格', () => {
    for (let i = 0; i < 40; i++) {
      const [lat, lng] = [37.3 + i * 0.00031, -121.9 + i * 0.00037];
      for (const [dy, dx] of [[0.0017, 0], [-0.0017, 0], [0, 0.0022], [0, -0.0022]] as const) expect(near([shop('scc:1', 'A', lat + dy, lng + dx)], lat, lng, 200)).toEqual(['scc:1']);
    }
  });
  it('先列县里登记的，再列招牌名；100 米外的都排在后面', () => {
    const sign = shop('', 'Sign', 37.3, -121.9, { sign: 2 });
    expect(near([sign, TEA, shop('scc:3', 'FAR', 37.3015, -121.9)], 37.3, -121.9, 200)).toEqual(['scc:2', 'Sign', 'scc:3']);
  });
  it('店的仓库登记不列', () => {
    expect(near([shop('scc:4', 'TEA - REMOTE STORAGE - SC103', 37.3, -121.9), TEA])).toEqual(['scc:2']);
  });
  it('同一家的旧登记、只补中文名的、没有坐标的都不列', () => {
    const old = { ...NOODLE, id: 'scc:0', last: '2020-01' };
    expect(near([old, NOODLE, shop('', '面馆', 37.3, -121.9, { sign: 1 }), { ...TEA, lat: null, lng: null }])).toEqual(['scc:1']);
  });
});

describe('分组', () => {
  const grid = toGrid([NOODLE, TEA].map((s) => toEntry(s)));
  const group = (stays: Stay[], names: Parameters<typeof groupStays>[1], choices: Choices) => groupStays(stays, names, choices, nearby(stays, grid));
  it('100 米内没有店的单独放，最近去的在前', () => {
    const g = group([stay('B', 37.3008, -121.9, 9), { ...stay('A', 37.3, -121.9), last: Date.parse('2026-12-01T20:00:00Z') }, stay('FAR', 37.4, -121.9), stay('JUST', 37.2985, -121.9), stay('NOWHERE', null, null)], none, {});
    expect([g.todo, g.done, g.none].map((l) => l.map((s) => s.id))).toEqual([['A', 'B'], [], ['FAR', 'JUST', 'NOWHERE']]);
  });
  it('只有超市、学校，或店都离得远，就不太像餐厅', () => {
    const near = (s: Shop, lat = 37.3) => isLikely(nearby([stay('A', lat, -121.9)], toGrid([toEntry(s)])).get('A')!);
    expect(near(NOODLE)).toBe(true);
    expect(near(NOODLE, 37.3006)).toBe(false);
    for (const name of ['COSTCO WHOLESALE #470 - GROCERY', 'Club Demonstration Services Inc', "TRADER JOE'S #62", 'LINCOLN HIGH SCHOOL', '7-ELEVEN 2366']) expect(near({ ...NOODLE, name })).toBe(false);
    for (const name of ['Produced Cafe', 'Temples of Thai', 'Targetti Pizza', "Michael's at Shoreline"]) expect(near({ ...NOODLE, name })).toBe(true);
  });
  it('选过、忽略过、已有店名的不再问', () => {
    const g = group([stay('A', 37.3, -121.9), stay('I', 37.3, -121.9), stay('G', 37.3, -121.9), stay('T', 37.3, -121.9, 1, 'Old Cafe')], new Map([['G', { name: 'Shoes', address: '', food: false }]]), { A: [NOODLE], I: [] });
    expect(g.todo).toEqual([]);
    expect(g.done.map((s) => s.id)).toEqual(['A', 'I']);
  });
});

describe('选好以后', () => {
  it('可以一处选几家，忽略的不列', () => {
    const r = withChoices([stay('A', 37.3, -121.9, 2), stay('I', 37.3, -121.9)], none, { A: [NOODLE, TEA], I: [] });
    expect(r.places.map((p) => [p.id, p.visits])).toEqual([['scc:1', 2], ['scc:2', 2]]);
    expect(r.unresolved).toBe(0);
    expect(r.places[0]).toMatchObject({ street: '1 MAIN ST', city: 'SAN JOSE', address: '1 Main St, San Jose, CA 95129', last_visit: '2026-11-05' });
  });
  it('两个地点选了同一家就合成一条', () => {
    const later = { ...stay('B', 37.3, -121.9, 3), last: Date.parse('2026-12-01T20:00:00Z') };
    expect(withChoices([later, stay('A', 37.3, -121.9)], none, { A: [NOODLE], B: [NOODLE] }).places).toMatchObject([{ key: 'scc:1', visits: 4, last_visit: '2026-12-01' }]);
  });
  it('和 Google 给的店名可以一起用，自己选的优先', () => {
    const names = new Map([['A', { name: 'Wrong', address: '', food: true }], ['G', { name: 'Pho', address: '', food: true }]]);
    expect(withChoices([stay('A', 37.3, -121.9, 2), stay('G', 37.3, -121.9)], names, { A: [TEA] }).places.map((p) => p.name)).toEqual(['TEA', 'Pho']);
  });
  it('地图数据里的店没有编号，后来选定了登记就用那个编号', () => {
    const sign = shop('', 'Sign Name', 37.3, -121.9);
    expect(withChoices([stay('A', 37.3, -121.9)], none, { A: [sign] }).places[0]!.id).toBe('');
    expect(withChoices([stay('A', 37.3, -121.9)], none, { A: [{ ...sign, reg: 'scc:7' }] }).places[0]).toMatchObject({ key: 'Sign Name|9 MAIN ST|SAN JOSE', id: 'scc:7' });
  });
});

describe('时间段', () => {
  const at = (id: string, ...days: string[]) => ({ ...stay(id, 37.3, -121.9), times: days.map((d) => Date.parse(`${d}T20:00:00Z`)) });
  it('月份连着排，跨年也对，按湾区时间算', () => {
    expect(monthsOf([at('A', '2026-02-03', '2025-11-20')])).toEqual(['2025-11', '2025-12', '2026-01', '2026-02']);
    expect(monthsOf([{ ...stay('A', 0, 0), times: [Date.parse('2026-01-01T05:00:00Z')] }])).toEqual(['2025-12']);
    expect(monthsOf([])).toEqual([]);
  });
  it('给出这几个月里最近的一次', () => {
    const c = calendarOf([at('A', '2026-02-03', '2025-11-20', '2025-11-02')]);
    expect(lastIn(c, 'A', ['2025-10', '2025-11'])).toBe(Date.parse('2025-11-20T20:00:00Z'));
    expect(lastIn(c, 'A', ['2025-12'])).toBe(0);
  });
});

describe('盒子', () => {
  it('点一下放进去，再点拿出来，拿空了算没确认', () => {
    expect(toggled(undefined, NOODLE)).toEqual([NOODLE]);
    expect(toggled([], NOODLE)).toEqual([NOODLE]);
    expect(toggled([NOODLE, TEA], NOODLE)).toEqual([TEA]);
    expect(toggled([NOODLE], NOODLE)).toBeNull();
  });
  it('同一家只算一次，刚选的在前，不是这次导入的不算', () => {
    const box = boxOf([stay('A', 37.3, -121.9), stay('B', 37.3, -121.9)], { OLD: [NOODLE], A: [NOODLE, TEA], B: [NOODLE] });
    expect(box.map((b) => [b.shop.id, b.from])).toEqual([['scc:1', ['B', 'A']], ['scc:2', ['A']]]);
  });
});

it('存坏了的选择不要，好的留下', () => {
  const good: Choices = { A: [NOODLE], I: [] };
  expect(readChoices({ ...good, X: 'no', Y: [{ id: 3 }], Z: [null] })).toEqual(good);
  for (const bad of [null, 3, 'x', [1]]) expect(readChoices(bad)).toEqual({});
});

it('after ignoring a stop, goes on to the next one without an answer', () => {
  const list = ['A', 'B', 'C', 'D'].map((id) => stay(id, 37.3, -121.9));
  expect(nextOpen(list, 'A', {})).toBe('B');
  expect(nextOpen(list, 'A', { B: [], C: [NOODLE] })).toBe('D');
  expect(nextOpen(list, 'D', { A: [], B: [] })).toBe('C');
  expect(nextOpen(list, 'D', { A: [], B: [], C: [NOODLE] })).toBeNull();
});
