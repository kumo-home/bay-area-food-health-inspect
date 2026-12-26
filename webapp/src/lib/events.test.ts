import { afterEach, describe, expect, it } from 'vitest';
import css from '../styles.css?raw';
import { EVENT_GROUPS, EVENT_ICONS, EVENT_TYPES, eventCloud, eventCounts, eventHint, eventName, eventNames, cardAt, cardKinds, FAN, fanAngle, fanPivot } from './events';
import { setLang } from './lang';
import { eventsIn, filterEvents, linkedPlace, recentPlaces, visitedPlaces } from './places';
import type { EventType, Inspection, Kind, RecentItem, VisitedPlace } from './types';

const today = new Date(2026, 11, 23);
const item = (id: string, types: EventType[] | undefined, score: number | null = 70): RecentItem => ({
  id, county: 'santa_clara', name: 'EXAMPLE', address: '1 Example St', city: 'San Jose', link: '', lat: 37.3, lng: -121.9, approx: false, passed_on: null,
  events: [{ date: '2026-12-20', result: 'conditional_pass', score, types }],
});
const show = (...items: RecentItem[]) => recentPlaces(items, { days: 30, closureOnly: false, later: 'all', events: true }, today);
afterEach(() => setLang('zh'));

describe('事件视图', () => {
  it('图标画问题类型，不画分数', () => {
    expect(show(item('a', ['roach', 'temp']))[0]).toMatchObject({ badge: '', summary: '蟑螂、食物温度 · 12月20日', event: { types: ['roach', 'temp'], visits: [{ date: '2026-12-20', result: 'conditional_pass', types: ['roach', 'temp'] }] } });
  });
  it('归不进去的算“其他”，没查到类型的照旧画牌色', () => {
    const [other, unknown] = show(item('a', []), item('b', undefined));
    expect(other!.event!.types).toEqual(['other']);
    expect(unknown).toMatchObject({ badge: '', summary: '12月20日 · 70 分' });
    expect(unknown!.event).toBeUndefined();
  });
  it('筛选的分组不漏也不重复', () => {
    expect(EVENT_GROUPS().flatMap(([, types]) => types).sort()).toEqual([...EVENT_TYPES].sort());
  });
  it('评分视图不受影响', () => {
    expect(recentPlaces([item('a', ['roach'])], { days: 30, closureOnly: false, later: 'all' }, today)[0]).toMatchObject({ badge: '70', summary: '12月20日 · 70 分' });
  });
  it('按类型筛选时，图标换成选的那一类', () => {
    const places = show(item('a', ['roach', 'temp']), item('b', ['temp']), item('c', ['water']));
    expect(filterEvents(places, ['temp'], today).map((p) => [p.key, p.event!.types, p.summary])).toEqual([['a', ['temp', 'roach'], '食物温度、蟑螂 · 12月20日'], ['b', ['temp'], '食物温度 · 12月20日']]);
    expect(filterEvents(places, [])).toBe(places);
    expect(eventCounts(places)).toEqual([['roach', 1], ['water', 1], ['temp', 2]]);
  });
  it('几次检查查到的叠在一起，最近一次里最严重的在最前', () => {
    const twice = { ...item('a', []), events: [{ date: '2026-12-20', result: 'conditional_pass' as const, score: 70, types: ['temp', 'hands'] as EventType[] }, { date: '2026-12-10', result: 'closure' as const, score: 50, types: ['roach', 'temp'] as EventType[] }] };
    const [p] = show(twice);
    expect(p).toMatchObject({ kind: 'conditional_pass', summary: '食物温度、洗手卫生 · 12月20日', event: { types: ['temp', 'hands', 'roach'] } });
    // Select cockroach → show only the inspection with cockroach violation
    expect(filterEvents([p!], ['roach'], today)[0]).toMatchObject({ kind: 'closure', tag: '红牌', summary: '蟑螂、食物温度 · 12月10日', event: { types: ['roach', 'temp', 'hands'], date: '2026-12-10' } });
    // Use the placard from the inspection that reported each finding.
    expect(cardKinds(p!.event!)).toEqual(['conditional_pass', 'conditional_pass', 'closure']);
  });
  it('筛到更早的一次时，不发红光，也按那一次的日期排', () => {
    const recent = { ...item('a', []), events: [{ date: '2026-12-20', result: 'conditional_pass' as const, score: 70, types: ['temp'] as EventType[] }, { date: '2026-12-01', result: 'closure' as const, score: 50, types: ['roach'] as EventType[] }] };
    const later = { ...item('b', []), events: [{ date: '2026-12-10', result: 'closure' as const, score: 50, types: ['roach'] as EventType[] }] };
    const places = show(recent, later);
    expect(places.map((p) => [p.key, p.event!.live])).toEqual([['a', true], ['b', true]]);
    expect(filterEvents(places, ['roach'], today).map((p) => [p.key, p.event!.live, p.event!.date])).toEqual([['b', true, '2026-12-10'], ['a', false, '2026-12-01']]);
    expect(filterEvents(places, ['temp'], today).map((p) => [p.key, p.event!.live])).toEqual([['a', true]]);
  });
  it('后续已通过的默认也显示，由筛选决定', () => {
    const old = { ...item('a', ['roach']), passed_on: '2026-12-22' };
    expect(show(old)[0]).toMatchObject({ passedOn: '2026-12-22', kind: 'conditional_pass' });
    expect(recentPlaces([old], { days: 30, closureOnly: false, later: 'open', events: true }, today)).toEqual([]);
  });
  it('我去过的：现在通过、以前有问题的算历史，一直通过的照旧画牌色', () => {
    const place: VisitedPlace = { key: 'P', name: 'Example', street: '', city: '', address: '', lat: 1, lng: 1, visits: 1, last_visit: '' };
    const go = (date: string, result: Kind, events: RecentItem['events']) => visitedPlaces([place], new Map([['P', { status: 'ok', date, result, score: 95, score_date: date, events }]]), false, true, today, true)[0]!;
    const bad = { date: '2026-10-01', result: 'closure' as const, score: null, types: ['sewage'] as EventType[] };
    expect(go('2026-12-01', 'pass', [bad])).toMatchObject({ kind: 'closure', tag: '红牌', badge: '', past: false, passedOn: '2026-12-01', summary: '污水 · 10月1日', event: { types: ['sewage'] } });
    expect(go('2026-10-01', 'closure', [bad]).passedOn).toBeNull();
    expect(go('2026-10-01', 'pass', [bad]).passedOn).toBeNull(); // No known order within the same day.
    const clean = go('2026-12-01', 'pass', []);
    expect(clean).toMatchObject({ kind: 'pass', badge: '', passedOn: null });
    expect(clean.event).toBeUndefined();
  });
  it('从搜索或链接打开的店也一样', () => {
    const row = (date: string, result: Kind, types?: EventType[]): Inspection => ({ inspection_id: date, date, type: null, result, score: 80, estimate: null, comment: null, violations: [], report_url: null, types });
    const h = { status: 'ok', message: null, restaurant: { name: 'EXAMPLE', latitude: 37, longitude: -122 }, inspections: [row('2026-12-01', 'pass'), row('2026-11-01', 'conditional_pass', ['temp'])], source_links: [] };
    expect(linkedPlace('scc:A', h, today, true)).toMatchObject({ kind: 'conditional_pass', passedOn: '2026-12-01', event: { types: ['temp'] } });
    expect(linkedPlace('scc:A', h, today)).toMatchObject({ kind: 'pass', badge: '80', passedOn: null });
  });
  it('类型太多时只写前三个', () => {
    expect(eventNames(['sewage', 'roach', 'temp', 'hands'])).toBe('污水、蟑螂、食物温度等 4 类');
    setLang('en');
    expect(eventNames(['sewage', 'roach', 'temp', 'hands'])).toBe('Sewage, Cockroaches, Food temperature +1');
  });
  it('每一类都有图标、名称和说明', () => {
    expect(EVENT_TYPES.filter((x) => !EVENT_ICONS[x])).toEqual(['other']);
    setLang('en');
    for (const x of EVENT_TYPES) expect(eventName(x) + eventHint(x)).not.toMatch(/[\u4e00-\u9fff]/);
  });
});

describe('卡片展开和红光', () => {
  const live = (date: string, passed_on: string | null = null, days: number | null = null) =>
    recentPlaces([{ ...item('a', ['roach']), passed_on, events: [{ date, result: 'closure', score: 50, types: ['roach'] }] }], { days, closureOnly: false, later: 'all', events: true }, today)[0]?.event?.live;
  it('近 90 天查到、之后没看到通过的才有红光', () => {
    expect(live('2026-12-20')).toBe(true);
    expect(live('2026-12-20', '2026-12-22')).toBe(false);
    expect(live('2026-06-01')).toBe(false);
  });
  it('最前面那张往左歪，后面的往右，展开后差得更开', () => {
    for (const n of [2, 3]) for (const [open, { step }] of [[0, FAN.shut], [1, FAN.open]] as const) {
      const angles = Array.from({ length: n }, (_, back) => fanAngle(back, n, open));
      expect(angles[0]).toBeLessThan(0);
      expect(angles[1]! - angles[0]!).toBeCloseTo(step);
    }
    expect(fanAngle(0, 1, 1)).toBeCloseTo(0);
  });
  it('全展开时每张至少露出六成', () => {
    for (const n of [2, 3]) {
      const seen = Array<number>(n).fill(0);
      const at = 0.02;
      for (let x = -1.5; x < 3; x += at) for (let y = -1.5; y < 2.5; y += at) {
        const back = cardAt(x, y, n, 1);
        if (back >= 0) seen[back]! += at * at;
      }
      expect(Math.min(...seen)).toBeGreaterThan(0.6);
    }
  });
  it('网页里的角度和地图上的一样', () => {
    const rule = (open: number) => `--step: ${+fanAngle(1, 1, open).toFixed(1)}deg; --pivot: ${+fanPivot(open).toFixed(2)};`;
    expect(css).toContain(`.event-cards { --size: 28px; ${rule(0)}`);
    expect(css).toContain(`.row[aria-current='true'] .event-cards { ${rule(FAN.picked)} }`);
    expect(css).toContain(`.row:hover .event-cards { ${rule(1)} }`);
  });
});

describe('大卡片的反面', () => {
  const visit = (date: string, result: Kind, types?: EventType[]) => ({ inspection_id: date, date, type: null, result, score: null, estimate: null, comment: null, violations: null, report_url: null, types }) satisfies Inspection;
  const health = (...inspections: Inspection[]) => ({ status: 'ok', message: null, restaurant: null, inspections, source_links: [] });
  it('从检查记录里拼出最近一次黄/红牌的问题，写明后来有没有通过', () => {
    const seen = eventsIn(health(visit('2026-12-20', 'pass'), visit('2026-12-10', 'closure', ['roach', 'temp']), visit('2026-01-05', 'conditional_pass', ['hands'])), today);
    expect(seen.event!.visits[0]).toMatchObject({ date: '2026-12-10', types: ['roach', 'temp'] });
    expect(seen.passedOn).toBe('2026-12-20');
    expect(eventsIn(health(visit('2026-12-10', 'closure', ['roach'])), today).passedOn).toBeNull();
  });
  it('所有问题都放在一起：最近一次的在前，之后没再查到的算历史；通过之后全算历史', () => {
    const found = [visit('2026-12-10', 'closure', ['temp', 'roach']), visit('2026-12-09', 'closure', ['temp', 'hands']), visit('2026-01-05', 'conditional_pass', ['sewage', 'hands'])];
    expect(eventCloud(eventsIn(health(...found), today).event!, false)).toEqual([{ type: 'roach', now: true, times: 1 }, { type: 'temp', now: true, times: 2 }, { type: 'sewage', now: false, times: 1 }, { type: 'hands', now: false, times: 2 }]);
    expect(eventCloud(eventsIn(health(visit('2026-12-20', 'pass'), ...found), today).event!, true).map((x) => x.now)).toEqual([false, false, false, false]);
  });
  it('同一天有几份记录时，同一类问题只算一次', () => {
    const found = [visit('2026-12-10', 'closure', ['water']), visit('2026-12-10', 'conditional_pass', ['water']), visit('2026-01-05', 'closure', ['water'])];
    expect(eventCloud(eventsIn(health(...found), today).event!, false)).toEqual([{ type: 'water', now: true, times: 2 }]);
  });
  it('次数按更早的记录一起数，但不加进更早才有的类型', () => {
    const shown = eventsIn(health(visit('2026-12-10', 'closure', ['water']), visit('2026-12-01', 'closure', [])), today).event!;
    const record: { date: string; types: EventType[] }[] = [{ date: '2026-12-10', types: ['water'] }, { date: '2026-12-01', types: [] }, { date: '2025-06-01', types: ['water', 'roach'] }, { date: '2025-01-01', types: [] }];
    expect(eventCloud(shown, false, record)).toEqual([{ type: 'water', now: true, times: 2 }, { type: 'other', now: false, times: 2 }]);
  });
  it('没有黄/红牌，或官方没写类型时没有事件', () => {
    expect(eventsIn(health(visit('2026-12-20', 'pass')), today).event).toBeUndefined();
    expect(eventsIn(health(visit('2026-12-20', 'closure')), today).event).toBeUndefined();
    expect(eventsIn(health(), today)).toEqual({});
  });
});
