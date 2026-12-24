import { describe, expect, it } from 'vitest';
import { formatDate, fullAddress, mainViolations, mergeHistory, readable, recentPlaces, spread, visitedPlaces, windowStart } from './places';
import { searchPlaces } from './search';
import type { Health, Inspection, Lookup, RecentItem, RecentResponse, VisitedPlace } from './types';

const today = new Date(2026, 11, 23);
const item = (over: Partial<RecentItem>): RecentItem => ({
  id: 'scc:A', county: 'santa_clara', name: 'EXAMPLE NOODLE', address: '1 Example St', city: 'San Jose', link: '', lat: 37.3, lng: -121.9,
  approx: false, passed_on: null, events: [{ date: '2026-12-20', result: 'conditional_pass', score: 70 }], ...over,
});
const all = { days: 90, closureOnly: false, hidePassed: false };
const place: VisitedPlace = { key: 'P', name: 'Example', street: '1 Example St', city: 'San Jose', address: '1 Example St, San Jose', lat: 37.3, lng: -121.9, visits: 3, last_visit: '2026-11-01' };
const visited = (h: Lookup, estimates = true) => visitedPlaces([place], new Map([['P', h]]), false, estimates, today)[0]!;

describe('mainViolations', () => {
  const v = (description: string, critical: boolean | null) => ({ code: null, description, critical, comment: null });
  const check = (result: Inspection['result'], violations: Inspection['violations']) => ({ result, violations }) as Inspection;
  it('uses the inspection the pin shows, serious ones first', () => {
    const list = [check('pass', [v('later', false)]), check('conditional_pass', [v('a', false), v('b', true), v('c', null)]), check('conditional_pass', [v('old', true)])];
    const found = mainViolations(list, 'conditional_pass')!;
    expect(found).toMatchObject({ total: 3, critical: 1 });
    expect(found.top.map((x) => x.description)).toEqual(['b', 'a']);
  });
  it('tells missing details from no violations', () => {
    expect(mainViolations([check('closure', null)], 'closure')).toBeNull();
    expect(mainViolations([], 'closure')).toBeNull();
    expect(mainViolations([check('closure', [])], 'closure')!.total).toBe(0);
  });
});

describe('recentPlaces', () => {
  it('counts only inspections inside the window', () => {
    const it2 = item({ events: [{ date: '2026-12-20', result: 'conditional_pass', score: 70 }, { date: '2026-10-05', result: 'closure', score: 50 }] });
    expect(recentPlaces([it2], all, today)[0]!.extra).toContain('2 次');
    expect(recentPlaces([it2], { ...all, days: 7 }, today)[0]!.extra).toBe('');
    expect(recentPlaces([it2], { ...all, days: 7, closureOnly: true }, today)).toHaveLength(0);
    expect(recentPlaces([it2], { ...all, closureOnly: true }, today)).toHaveLength(1);
  });
  it('includes today in an N-day window', () => {
    expect(windowStart(7, today)).toBe('2026-12-17');
    expect(recentPlaces([item({ events: [{ date: '2026-12-16', result: 'closure', score: null }] })], { ...all, days: 7 }, today)).toHaveLength(0);
  });
  it('can hide places that passed later', () => {
    const passed = item({ passed_on: '2026-12-22' });
    expect(recentPlaces([passed], all, today)[0]!.passedOn).toBe('2026-12-22');
    expect(recentPlaces([passed], { ...all, hidePassed: true }, today)).toHaveLength(0);
  });
});

describe('fullAddress', () => {
  const all = { days: null, closureOnly: false, hidePassed: false };
  const at = (postal_code?: string | null) => fullAddress(recentPlaces([item({ postal_code })], all, today)[0]!);
  it('adds the official ZIP and never invents one', () => {
    expect(at('95050-1234')).toBe('1 Example St, San Jose, CA\u00a095050');
    expect([at(null), at(''), at()]).toEqual(Array(3).fill('1 Example St, San Jose'));
  });
  it('falls back to the ZIP from the single-place lookup, without repeating one', () => {
    const health = { restaurant: { postal_code: '95122' } } as Health;
    expect(fullAddress({ where: '1 A St, San Jose', zip: '' }, health)).toBe('1 A St, San Jose, CA\u00a095122');
    expect(fullAddress({ where: '1 A St, San Jose, CA 95050, USA', zip: '' }, health)).toBe('1 A St, San Jose, CA 95050, USA');
  });
});

describe('visitedPlaces', () => {
  it('does not put a score from an earlier visit on the pin', () => {
    const p = visited({ status: 'ok', result: 'pass', date: '2026-12-16', score: 74, score_date: '2026-12-13', problems: 1, checked: 3 });
    expect([p.badge, p.past]).toEqual(['', true]);
    expect(p.summary).toContain('74 分（12月13日）');
  });
  it('always marks estimates with ≈', () => {
    const p = visited({ status: 'ok', result: 'pass', date: '2026-12-16', score: null, estimate: { score: 86, low: 83, high: 91 }, estimate_date: '2026-12-16', problems: 0 });
    expect([p.badge, p.guess]).toEqual(['≈86', true]);
    expect(p.summary).toContain('估算 ≈86（83–91）');
  });
  it('drops estimates everywhere when they are switched off', () => {
    const p = visited({ status: 'ok', result: 'pass', date: '2026-12-16', score: null, estimate: { score: 86, low: 83, high: 91 }, estimate_date: '2026-12-16', problems: 0 }, false);
    expect([p.badge, p.guess, p.summary.includes('≈')]).toEqual(['', false, false]);
  });
  it('explains missing results instead of implying a pass', () => {
    expect(visited({ status: 'not_found' })).toMatchObject({ kind: 'unknown', id: null });
    expect(visited({ status: 'not_found' }).summary).toContain('不代表');
    expect(visited({ status: 'error' }).summary).toContain('稍后再试');
    expect(visited({ status: 'skipped', note: '请打开官方查询页' }).summary).toBe('请打开官方查询页');
  });
});

it('searches every word in name and address', () => {
  const places = recentPlaces([item({}), item({ id: 'scc:B', name: 'OTHER', city: 'Milpitas' })], all, today);
  expect(searchPlaces(places, 'noodle jose').places).toHaveLength(1);
  expect(searchPlaces(places, '  ').places).toHaveLength(2);
});

it('separates places that share a coordinate', () => {
  const pts = spread(recentPlaces([item({}), item({ id: 'scc:B' }), item({ id: 'scc:C', lat: null })], all, today));
  expect(pts).toHaveLength(2);
  expect(pts[0]!.lng).not.toBe(pts[1]!.lng);
});

it('formats dates', () => {
  expect(formatDate('2026-12-03', today)).toBe('12月3日');
  expect(formatDate('2025-12-03', today)).toBe('2025年12月3日');
  expect(formatDate(null, today)).toBe('日期不明');
});

it('全大写的店名改成好读的大小写，已有小写的不动', () => {
  expect(readable('KING TULLY SHELL')).toBe('King Tully Shell');
  expect(readable("MCDONALD'S OF THE BAY")).toBe("McDonald's of the Bay");
  expect(readable("O'BRIEN CAFÉ - KBBQ")).toBe("O'Brien Café - KBBQ");
  expect(readable('525 W 3RD AV, SAN MATEO')).toBe('525 W 3rd Av, San Mateo');
  expect(readable('LONG HOUSE, THE')).toBe('Long House, The');
  expect(readable('iniBurger SF')).toBe('iniBurger SF');
});

describe('不限时间', () => {
  const list = (since: string, items: RecentItem[]) => ({ since, items }) as RecentResponse;
  const on = (...dates: string[]) => dates.map((date) => ({ date, result: 'closure' as const, score: null }));
  it('最近的以新名单为准，更早的用历史补上', () => {
    const now = list('2026-09-25', [item({ id: 'A', events: on('2026-12-20') })]);
    const old = list('2024-01-01', [
      item({ id: 'A', events: on('2026-11-01', '2025-02-02') }),
      item({ id: 'B', events: on('2026-11-01') }),
      item({ id: 'C', events: on('2024-03-03') }),
    ]);
    const got = mergeHistory(now, old).map((i) => [i.id, i.events.map((e) => e.date)]);
    expect(got).toEqual([['A', ['2026-12-20', '2025-02-02']], ['C', ['2024-03-03']]]);
    expect(mergeHistory(null, old)).toHaveLength(3);
    expect(mergeHistory(now, null)).toHaveLength(1);
  });
  it('多年前的记录也列出来', () => {
    const items = [item({ events: on('2015-02-20') })];
    expect(recentPlaces(items, { ...all, days: null }, today)[0]!.summary).toContain('2015年');
    expect(recentPlaces(items, all, today)).toHaveLength(0);
  });
});
