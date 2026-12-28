import { beforeEach, expect, it, vi } from 'vitest';
import { pinId } from '../map/pins';
import { stacks } from '../map/stacks';
import { emptyGroup, groupFor, groupLine, groupLook, groupPlaces, matchLine, membersOf, unitCount, unitName, withGroups } from './groups';
import { setLang } from './lang';
import { byScore, filterEvents, ratedItems, ratedPlaces, recentPlaces, shownTypes } from './places';
import { filterSigns, signCounts } from './ratings';
import { matchPlaces } from './results';
import { filterTypes } from './shop-types';
import type { RatedRow, ShopType } from './types';

vi.mock('#region', () => import('../regions/seattle'));
beforeEach(() => setLang('zh'));

const TODAY = new Date('2026-12-26T00:00:00');
type Change = Partial<Record<number, unknown>>;
const row = (id: string, name: string, more: Change = {}) =>
  Object.assign([id, name, '500 9TH AVE N', 'SEATTLE', '98109', 47.62, -122.34, 'Excellent', 0, '2026-12-01', '2026-12-01', 'pass', [], null, 'market', 'county', -1, ''], more) as unknown as RatedRow;
const failed = (date: string, types: string[], points = 25): Change => ({ 8: points, 9: date, 10: date, 11: 'unsatisfactory', 12: [[date, 'unsatisfactory', points, types]] });

const places: [string, ShopType][] = [['Safeway #1477', 'market']];
const shops = [
  row('4', 'CORNER CAFE', { 10: '2026-12-20', 14: 'eat' }),
  row('1', 'SAFEWAY #1477 - BAKERY', { 16: 0, 17: '@bakery' }),
  row('2', 'SAFEWAY #1477 - DELI', { 7: 'Good', ...failed('2026-12-10', ['cold']), 16: 0, 17: '@deli' }),
  row('3', 'STARBUCKS @ SAFEWAY #1477', { 7: 'Not Rated', 8: 40, 14: 'eat', 16: 0, 17: '@starbucks' }),
];
const index = membersOf({ county: 'king', shops, places });
const rated = withGroups(ratedPlaces('king', shops, false, TODAY), index);
const items = withGroups(recentPlaces(ratedItems('king', shops), { days: null, closureOnly: false, later: 'all', events: true }, TODAY), index);
const KEY = 'group:king:1';

it('turns the permits of one supermarket into one place, worst department first', () => {
  const list = groupPlaces(rated);
  expect(list.map((p) => p.key)).toEqual(['king:4', KEY]);
  const place = list[1]!;
  expect([place.name, place.id, place.badge, place.score, place.alert]).toEqual(['Safeway #1477', null, '', 60, true]);
  expect(place.members!.map((m) => m.unit)).toEqual(['熟食', '烘焙', 'Starbucks 柜台']);
  expect(place.summary).toBe('3 个部门 · 最近检查 12月10日');
  expect(groupLine(place)).toBe('1 个优秀，1 个良好，1 个没有评级；熟食最近不合格');
});

it('shows the whole place when one department matches, and says which one', () => {
  const find = (query: string) => groupPlaces(matchPlaces(rated, query).places, rated);
  for (const query of ['safeway 1477', 'starbucks', '熟食']) expect(find(query).map((p) => [p.key, p.members!.length])).toEqual([[KEY, 3]]);
  expect(matchLine(find('starbucks')[0]!)).toBe('符合条件的：Starbucks 柜台');
  expect(matchLine(find('safeway 1477')[0]!)).toBe('');
  const good = groupPlaces(filterSigns(rated, ['good'], false), rated);
  expect(good.map((p) => [p.key, p.members!.length, matchLine(p)])).toEqual([[KEY, 3, '符合条件的：熟食']]);
  expect(filterSigns(rated, ['okay'], false)).toEqual([]);
});

it('counts a place once per rating and gives all its permits the type of the place', () => {
  expect([...signCounts(groupPlaces(rated))]).toEqual([['excellent', 2], ['good', 1], ['okay', 0], ['improve', 0], ['none', 1]]);
  expect(groupPlaces(filterTypes(rated, ['eat']), rated).map((p) => p.key)).toEqual(['king:4']);
  expect(byScore(groupPlaces(rated), 'low')[0]!.key).toBe(KEY);
});

it('leaves other shops of the address apart under one marker', () => {
  expect(stacks(groupPlaces(rated)).groups.map((g) => g.places.length)).toEqual([2]);
  expect(stacks(groupPlaces(rated.filter((p) => p.group))).single.map((s) => s.place.key)).toEqual([KEY]);
});

it('draws the shares of the ratings and a symbol instead of a score', () => {
  expect(pinId(groupPlaces(rated)[1]!)).toBe('place|0|0|0|0|0|1|1|0|3|!|market');
  expect(pinId(groupPlaces(items)[0]!)).toMatch(/^cards\|/);
  const look = (type: ShopType, n: number) => groupLook({ key: '', name: '', type, ids: Array(n).fill('') });
  expect([look('market', 20), look('eat', 113), look('eat', 2), look('canteen', 5)]).toEqual(['market', 'venue', 'eat', 'office']);
});

it('joins the problems of the departments in event view', () => {
  const more = [...shops.slice(0, 3), row('3', 'STARBUCKS @ SAFEWAY #1477', { ...failed('2026-11-10', ['pest']), 10: '2026-11-20', 11: 'pass', 13: '2026-11-20', 16: 0, 17: '@starbucks' })];
  const list = withGroups(recentPlaces(ratedItems('king', more), { days: null, closureOnly: false, later: 'all', events: true }, TODAY), membersOf({ county: 'king', shops: more, places }));
  const [place, ...others] = groupPlaces(filterEvents(list, shownTypes([]), TODAY));
  expect(others).toEqual([]);
  expect([place!.key, place!.event!.types, place!.event!.date, place!.passedOn]).toEqual([KEY, ['cold', 'pest'], '2026-12-10', null]);
  expect(place!.summary).toMatch(/^熟食 · /);
  expect(place!.extra).toBe('3 个部门中 2 个查到问题');
  // Only the Starbucks had pests, and it has passed since.
  const pest = groupPlaces(filterEvents(list, ['pest'], TODAY))[0]!;
  expect([pest.members!.map((m) => m.unit), pest.passedOn]).toEqual([['Starbucks 柜台'], '2026-11-20']);
});

it('finds the place from its key or from any permit in it', () => {
  const group = groupFor(index, 'king:3')!;
  expect(group.key).toBe(KEY);
  expect(groupFor(index, KEY)).toBe(group);
  expect(groupFor(index, 'group:king:3')).toBe(group);
  expect(groupFor(index, 'king:4')).toBeUndefined();
  const empty = emptyGroup(group, rated[1]!);
  expect([empty.key, empty.members, empty.badge, pinId(empty)]).toEqual([KEY, [], '', 'pin|unknown||0|0|0']);
});

it('names the parts in both languages', () => {
  const market = { type: 'market' as const };
  const office = { type: 'canteen' as const };
  const names = () => [unitName('@deli', market), unitName('', market), unitName('@vending 4-81', office), unitName('CAFE MARIO', office)];
  expect(names()).toEqual(['熟食', '未注明部门', '自动售货 4-81', 'Cafe Mario']);
  setLang('en');
  expect(names()).toEqual(['Deli', 'Department not stated', 'Vending 4-81', 'Cafe Mario']);
  expect(unitCount(groupFor(index, KEY)!, 1)).toBe('1 department');
});
