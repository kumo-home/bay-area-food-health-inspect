import { describe, expect, it, vi } from 'vitest';
import { clusterId, pinId, ringTone, toneOf } from '../map/pins';
import { stacks } from '../map/stacks';
import { street } from './directory';
import { EVENT_GROUPS, EVENT_ICONS, EVENT_TYPES, eventCloud, eventHint, eventName } from './events';
import { setLang } from './lang';
import { byScore, eventsIn, filterEvents, ratedItems, ratedPlaces, recentPlaces, shownTypes } from './places';
import { filterSigns, pointsBadge, signCounts, signOf } from './ratings';
import { filterTypes, listedType, shopTypeCounts, shopTypeText, typeIn } from './shop-types';
import type { EventType, Inspection, Kind, RatedRow } from './types';
import { zhTitle, zhType } from './violations';

vi.mock('#region', () => import('../regions/seattle'));

const TODAY = new Date('2026-12-26T00:00:00');
const ROUTINE = 'Routine Inspection/Field Review';
const row = (id: string, more: Partial<Record<number, unknown>> = {}): RatedRow =>
  Object.assign([id, 'EXAMPLE CAFE', '500 9TH AVE N', 'SEATTLE', '98109', 47.62, -122.34, 'Excellent', 0, '2026-12-01', '2026-12-01', 'pass', [], null, 'eat', 'county'], more) as unknown as RatedRow;
const failed = (id: string, date: string, types = ['cold'], passed: string | null = null) =>
  row(id, { 8: 25, 9: date, 10: passed ?? date, 11: passed ? 'pass' : 'unsatisfactory', 12: [[date, 'unsatisfactory', 25, types]], 13: passed });
const one = (r: RatedRow, raw = false) => ratedPlaces('king', [r], raw, TODAY)[0]!;
const events = (rows: RatedRow[], days: number | null = null) => recentPlaces(ratedItems('king', rows), { days, closureOnly: false, later: 'all', events: true }, TODAY);

describe('score view', () => {
  it('counts down from 100 and shows a negative score as it is', () => {
    expect(one(row('A')).badge).toBe('100');
    expect(one(row('A', { 8: 25 })).badge).toBe('75');
    expect(one(row('A', { 8: 118 })).badge).toBe('−18');
  });
  it('can show the county points instead', () => {
    expect(pointsBadge(25, true)).toBe('−25');
    expect(pointsBadge(0, true)).toBe('0');
  });
  it('colours by rating, not by the latest result', () => {
    const p = one(failed('A', '2026-12-01'));
    expect([toneOf(p), p.alert]).toEqual(['excellent', true]);
  });
  it('drops the warning after a pass or after 90 days, and never says it was not corrected', () => {
    expect(one(failed('A', '2026-12-01', ['cold'], '2026-12-10')).alert).toBe(false);
    expect(one(failed('A', '2026-06-01')).alert).toBe(false);
    expect(JSON.stringify(one(failed('A', '2026-06-01')))).not.toContain('未改正');
  });
  it('sorts by score both ways, negative scores included, shops without one last', () => {
    const all = ratedPlaces('king', [row('A', { 8: null }), row('B', { 8: 25 }), row('C', { 8: 118 }), row('D'), row('E', { 8: 25 })], false, TODAY);
    const ids = (order: 'high' | 'low') => byScore(all, order).map((p) => p.id!.slice(5)).join('');
    expect([ids('high'), ids('low')]).toEqual(['DBECA', 'CBEDA']);
  });
  it('shows a closure without a rating or a score', () => {
    const p = one(row('A', { 8: 120, 11: 'closure' }));
    expect([toneOf(p), p.badge, p.sign]).toEqual(['closure', '', undefined]);
  });
  it('says when a failure has no published reason, and only for the latest inspection', () => {
    const none = (more = {}) => one(row('A', { 8: null, 9: null, 10: '2026-12-01', 11: 'unsatisfactory', 12: [['2026-12-01', 'unsatisfactory', 0, []]], ...more }));
    expect([none().badge, none().extra]).toEqual(['', '最近一次检查不合格，原因未公开']);
    expect(none({ 10: '2026-12-10', 11: 'pass' }).extra).toBe('');
    expect(one(failed('A', '2026-12-01')).extra).not.toContain('未公开');
  });
  it('takes anything unknown as not rated', () => {
    expect(['Okay', 'Needs To Improve', 'Not Rated', '', null].map(signOf)).toEqual(['okay', 'improve', 'none', 'none', 'none']);
  });
  it('filters by rating and by warning', () => {
    const all = ratedPlaces('king', [row('A'), row('B', { 7: 'Good' }), failed('C', '2026-12-01'), row('D', { 11: 'closure' })], false, TODAY);
    const ids = (list: typeof all) => list.map((p) => p.id!.slice(5)).sort();
    expect(ids(filterSigns(all, ['good'], false))).toEqual(['B']);
    expect(ids(filterSigns(all, [], true))).toEqual(['C', 'D']);
    expect(ids(filterSigns(all, ['excellent'], true))).toEqual(['C', 'D']); // Closed shops keep their rating
    expect(signCounts(all).get('excellent')).toBe(3);
  });
});

describe('event view', () => {
  it('tells past events with a pass from those that are only old', () => {
    const [now, passed, old] = ['A', 'B', 'C'].map((id, n) => events([failed(id, n === 2 ? '2026-06-01' : '2026-12-01', ['cold'], n === 1 ? '2026-12-10' : null)])[0]!);
    expect([now!.old, passed!.old, old!.old]).toEqual([false, false, true]);
    expect([ringTone(now!), ringTone(passed!), ringTone(old!)]).toEqual(['unsatisfactory', 'pass', 'unknown']);
  });
  it('hides paperwork until it is picked', () => {
    const list = events([failed('A', '2026-12-01', ['permit']), failed('B', '2026-12-01')]);
    expect(filterEvents(list, shownTypes([]), TODAY).map((p) => p.id)).toEqual(['king:B']);
    expect(filterEvents(list, shownTypes(['permit']), TODAY).map((p) => p.id)).toEqual(['king:A']);
  });
  it('keeps every closure when asked for closures, also with paperwork only', () => {
    const closed = (id: string, more: unknown[] = []) => row(id, { 10: '2026-12-01', 11: 'closure', 12: [['2026-12-01', 'closure', 30, ['permit']], ...more] });
    const list = recentPlaces(ratedItems('king', [closed('A'), closed('B', [['2026-11-01', 'unsatisfactory', 25, ['cold']]])]), { days: null, closureOnly: true, later: 'all', events: true }, TODAY);
    expect(filterEvents(list, shownTypes([]), TODAY, true).map((p) => [p.id, p.kind, p.event!.date, p.event!.types])).toEqual([['king:A', 'closure', '2026-12-01', ['permit']], ['king:B', 'closure', '2026-12-01', ['permit', 'cold']]]);
    expect(filterEvents(list, shownTypes([]), TODAY).map((p) => [p.id, p.kind])).toEqual([['king:B', 'unsatisfactory']]);
  });
  it('leaves out shops without events and offers only types the county can tell', () => {
    expect(events([row('A')])).toEqual([]);
    expect(EVENT_TYPES).not.toContain('roach');
  });
  it('has an icon, a name and a hint for every type, each in one group', () => {
    expect(EVENT_TYPES.filter((x) => !EVENT_ICONS[x])).toEqual(['other']);
    expect(new Set(EVENT_TYPES.map((x) => EVENT_ICONS[x]?.line)).size).toBe(EVENT_TYPES.length);
    expect(EVENT_GROUPS().flatMap(([, types]) => types).sort()).toEqual([...EVENT_TYPES].sort());
    setLang('en');
    for (const x of EVENT_TYPES) expect(eventName(x) + eventHint(x)).not.toMatch(/[\u4e00-\u9fff]/);
    setLang('zh');
  });
  it('keeps passes with light findings out until such a type is picked, and never warns about them', () => {
    const light = row('A', { 12: [['2026-12-01', 'pass', 5, ['dishes']]] });
    const list = events([light, failed('B', '2026-12-01', ['cold', 'dishes'])]);
    expect(filterEvents(list, shownTypes([]), TODAY).map((p) => [p.id, p.event!.types])).toEqual([['king:B', ['cold']]]);
    const picked = filterEvents(list, ['dishes'], TODAY);
    expect(picked.map((p) => [p.id, p.kind, p.event!.live, p.event!.types])).toEqual([['king:A', 'pass', false, ['dishes']], ['king:B', 'unsatisfactory', true, ['dishes', 'cold']]]);
    expect(picked[0]!.extra).toBe('检查合格，只有较轻的问题');
  });
  it('counts a later pass with light findings as a pass, not as the event', () => {
    const [p] = events([row('A', { 12: [['2026-12-10', 'pass', 5, ['dishes']], ['2026-12-01', 'unsatisfactory', 25, ['hands']]], 13: '2026-12-10' })]);
    expect(filterEvents([p!], shownTypes([]), TODAY)[0]).toMatchObject({ kind: 'unsatisfactory', passedOn: '2026-12-10', event: { types: ['hands'], date: '2026-12-01', live: false } });
    expect(filterEvents([p!], ['dishes'], TODAY)[0]).toMatchObject({ kind: 'pass', passedOn: null, event: { date: '2026-12-10' } });
  });
  it('puts the serious visit first on the card of a shop', () => {
    const seen = (date: string, result: Kind, types?: EventType[]) => ({ date, result, types }) as Inspection;
    const card = eventsIn({ status: 'ok', message: null, restaurant: null, source_links: [], inspections: [seen('2026-12-10', 'pass', ['dishes']), seen('2026-12-01', 'unsatisfactory', ['hands'])] }, TODAY);
    expect([card.passedOn, card.event!.date, eventCloud(card.event!, true).map((x) => x.type)]).toEqual(['2026-12-10', '2026-12-01', ['hands', 'dishes']]);
  });
});

describe('type of place', () => {
  const rows = [row('A'), row('B', { 14: 'corner', 15: 'name' }), failed('C', '2026-12-01')];
  it('filters and counts in both views', () => {
    const all = ratedPlaces('king', rows, false, TODAY);
    expect(filterTypes(all, ['corner']).map((p) => p.id)).toEqual(['king:B']);
    expect(filterTypes(all, [])).toHaveLength(3);
    expect(all.map((p) => listedType(p.type)).filter(Boolean)).toEqual(['便利店']);
    expect([...shopTypeCounts(all)]).toEqual([['eat', 2], ['corner', 1]]);
    expect(filterTypes(events(rows), ['eat']).map((p) => p.id)).toEqual(['king:C']);
  });
  it('says when the type is a guess', () => {
    expect(shopTypeText(typeIn(rows, 'king:B')!)).toContain('推测');
    expect(shopTypeText(typeIn(rows, 'king:A')!)).not.toContain('推测');
    expect(typeIn(rows, 'king:Z')).toBeUndefined();
  });
});

describe('same address', () => {
  it('makes one marker for shops at one point', () => {
    const { single, groups } = stacks(ratedPlaces('king', [row('A'), row('B'), row('C', { 5: 47.7 }), row('D', { 5: null, 6: null })], false, TODAY));
    expect(groups.map((g) => g.places.length)).toEqual([2]);
    expect(single.map((s) => s.place.id)).toEqual(['king:C']);
  });
  it('gives groups with a warning their own image', () => {
    expect(clusterId([1, 0], 1, true)).not.toBe(clusterId([1, 0], 1));
    expect(pinId(one(failed('A', '2026-12-01')))).not.toBe(pinId(one(failed('A', '2026-12-01', ['cold'], '2026-12-10'))));
  });
});

describe('King County wording', () => {
  it('reads directions on either side of the street name', () => {
    expect(street('500 9th Ave N')!.way).toBe('N');
    expect(street('4500 NE 45th St')!.way).toBe('NE');
  });
  it('translates items by number and the visit types', () => {
    expect(zhTitle({ code: '0400', description: 'Hands washed as required', critical: true, comment: null })).toBe('按要求洗手');
    expect(zhType(ROUTINE)).not.toBe(ROUTINE);
    expect(zhType('Return Inspection')).not.toBe('Return Inspection');
  });
});
