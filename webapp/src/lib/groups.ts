import { formatDate, readable } from './places';
import { t } from './lang';
import { signName } from './ratings';
import type { Place, PlaceGroup, RecentResponse, Sign } from './types';

/** One supermarket, office or stadium holds several permits, which the county inspects and rates one by one.
 * server/groups.py finds out which belong together. Here they become one place on the map and in the list.
 * Ratings and scores are never averaged: a place keeps the list of its permits. */

const PREFIX = 'group:';
export const isGroupKey = (key: string) => key.startsWith(PREFIX);

type Member = { group: PlaceGroup; unit: string };
const indexes = new WeakMap<object, Map<string, Member>>();

/** Full shop number -> the place it belongs to */
export function membersOf(data: Pick<RecentResponse, 'county' | 'shops' | 'places'>): Map<string, Member> {
  const { county, shops = [], places = [] } = data;
  let index = indexes.get(shops);
  if (!index) {
    index = new Map();
    const groups = places.map(([name, type]): PlaceGroup => ({ key: '', name: readable(name), type, ids: [] }));
    for (const s of shops) {
      const group = groups[s[16] ?? -1];
      if (!group) continue;
      const id = `${county}:${s[0]}`;
      group.ids.push(id);
      index.set(id, { group, unit: s[17] });
    }
    // Named after a permit, so that a shared link still finds the place after another permit is gone.
    for (const g of groups) if (g.ids.length) g.key = PREFIX + g.ids.sort()[0];
    indexes.set(shops, index);
  }
  return index;
}

/** The key of a place, or of any permit in it */
export const groupFor = (index: ReadonlyMap<string, Member>, key: string) => index.get(isGroupKey(key) ? key.slice(PREFIX.length) : key)?.group;

export const withGroups = (places: Place[], index: ReadonlyMap<string, Member>): Place[] => (index.size ? places.map((p) => {
  const m = index.get(p.key);
  // The deli of a supermarket counts as supermarket, whatever the county files it under.
  return m ? { ...p, group: m.group, unit: unitName(m.unit, m.group), type: m.group.type } : p;
}) : places);

/** Codes from DEPARTMENTS in server/groups.py */
const department = (code: string) => ({
  fuel: t('加油站小店', 'Fuel kiosk'),
  starbucks: t('Starbucks 柜台', 'Starbucks counter'),
  sushi: t('寿司柜台', 'Sushi counter'),
  cutfruit: t('现切水果', 'Cut fruit'),
  samples: t('试吃摊位', 'Samples'),
  meatfish: t('肉类和海鲜', 'Meat and seafood'),
  deli: t('熟食', 'Deli'),
  bakery: t('烘焙', 'Bakery'),
  meat: t('肉类', 'Meat'),
  fish: t('海鲜', 'Seafood'),
  grocery: t('杂货', 'Grocery'),
  produce: t('蔬果', 'Produce'),
  cheese: t('奶酪', 'Cheese'),
  coffee: t('咖啡', 'Coffee'),
  court: t('美食角', 'Food court'),
  vending: t('自动售货', 'Vending'),
} as Record<string, string>)[code];

export function unitName(unit: string, group: Pick<PlaceGroup, 'type'>): string {
  const [, code, rest] = /^@(\w+) ?(.*)$/.exec(unit) ?? [];
  if (code) return [department(code) ?? code, rest && readable(rest)].filter(Boolean).join(' ');
  return unit ? readable(unit) : group.type === 'market' ? t('未注明部门', 'Department not stated') : t('县里没有注明是哪一处', 'Not named by the county');
}

export type GroupLook = 'market' | 'venue' | 'office' | 'eat';
const LARGE = 12;
/** Which drawing stands for the place, in the list and on the map */
export const groupLook = ({ type, ids }: PlaceGroup): GroupLook => (type === 'market' || type === 'corner' ? 'market' : ids.length > LARGE ? 'venue' : type === 'eat' ? 'eat' : 'office');

export function unitCount(group: PlaceGroup, n = group.ids.length): string {
  if (group.type === 'market') return t(`${n} 个部门`, `${n} ${n === 1 ? 'department' : 'departments'}`);
  if (group.ids.length > LARGE) return t(`${n} 个摊位`, `${n} ${n === 1 ? 'stand' : 'stands'}`);
  return t(`${n} 处`, `${n} ${n === 1 ? 'area' : 'areas'}`);
}

const RANK: Sign[] = ['improve', 'okay', 'good', 'excellent', 'none'];
const rank = (p: Place) => (p.kind === 'closure' ? -2 : p.alert ? -1 : RANK.indexOf(p.sign ?? 'none'));
const newest = (a: string | null | undefined, b: string | null | undefined) => (b ?? '').localeCompare(a ?? '');
const eventDate = (p: Place) => p.event?.date;
const settled = (p: Place) => Number(!!p.passedOn || !!p.old);

/** What to look at first comes first: warnings, then the lower rating, then the lower score. With events,
 * those without a later pass, then the newest. */
const worst = (a: Place, b: Place) => (a.event && b.event ? settled(a) - settled(b) || newest(eventDate(a), eventDate(b)) : rank(a) - rank(b) || (a.score ?? 999) - (b.score ?? 999)) || a.unit!.localeCompare(b.unit!);

function one(group: PlaceGroup, members: Place[], shown: Place[]): Place {
  const top = members[0]!;
  const scores = members.flatMap((m) => m.score ?? []);
  const base = { ...top, key: group.key, id: null, name: group.name, unit: undefined, group, members, shown, extra: '', badge: '', score: scores.length ? Math.min(...scores) : undefined };
  if (!top.event) {
    const last = members.map((m) => m.last).sort(newest)[0];
    return { ...base, alert: members.some((m) => m.alert), tag: '', last, summary: [unitCount(group), last && t(`最近检查 ${formatDate(last)}`, `last inspected ${formatDate(last)}`)].filter(Boolean).join(' · ') };
  }
  const open = members.filter((m) => !m.passedOn);
  const visits = members.flatMap((m) => m.event!.visits);
  return {
    ...base,
    passedOn: open.length ? null : top.passedOn,
    summary: `${top.unit} · ${top.summary}`,
    extra: members.length > 1 ? t(`${unitCount(group)}中 ${members.length} 个查到问题`, `Problems in ${members.length} of ${unitCount(group)}`) : '',
    event: { types: [...new Set(members.flatMap((m) => m.event!.types))], visits, date: top.event.date, live: members.some((m) => m.event!.live) },
  };
}

/** Put the permits of one place together, at the position of the first. `all` are the permits before any
 * filter: one matching department shows the whole place. Without it only the permits given are members. */
export function groupPlaces(shown: Place[], all?: Place[]): Place[] {
  const hits = new Map<string, Place[]>();
  for (const p of shown) if (p.group) hits.set(p.group.key, [...(hits.get(p.group.key) ?? []), p]);
  if (!hits.size) return shown;
  const full = new Map<string, Place[]>();
  if (all && all !== shown) {
    for (const p of all) if (p.group && hits.has(p.group.key)) full.set(p.group.key, [...(full.get(p.group.key) ?? []), p]);
  }
  const done = new Set<string>();
  return shown.flatMap((p) => {
    if (!p.group) return [p];
    const { key } = p.group;
    if (done.has(key)) return [];
    done.add(key);
    const part = hits.get(key)!;
    const place = one(p.group, [...(full.get(key) ?? part)].sort(worst), part);
    return [{ ...place, away: p.away }];
  });
}

/** A place that the filters or the event view leave without any permit, still open in the detail */
export const emptyGroup = (group: PlaceGroup, sample: Place): Place => ({
  ...sample, key: group.key, id: null, name: group.name, unit: undefined, group, members: [], shown: [], kind: 'unknown', sign: undefined, alert: undefined, badge: '', score: undefined,
  tag: '', extra: '', summary: t('这段时间没有查到问题', 'No problems found in this period'),
});

/** 7 个优秀，1 个没有评级；熟食最近不合格 */
export function groupLine({ members = [] }: Place): string {
  const some = (name: string, n: number) => n && t(`${n} 个${name}`, `${n} ${name}`);
  const ratings = [some(t('关停', 'Closed'), members.filter((m) => m.kind === 'closure').length), ...([...RANK.slice(0, 4).reverse(), 'none'] as Sign[]).map((sign) => some(signName(sign), members.filter((m) => m.sign === sign).length))];
  const failed = members.filter((m) => m.alert);
  const named = failed.length < 3 && new Set(failed.map((m) => m.unit)).size === failed.length ? failed.map((m) => m.unit).join(t('、', ', ')) : t(`${failed.length} 个`, `${failed.length}`);
  return ratings.filter(Boolean).join(t('，', ', ')) + (failed.length ? t(`；${named}最近不合格`, `; ${named} failed recently`) : '');
}

/** Which permits made the place match, unless all did */
export function matchLine({ members = [], shown = [] }: Place): string {
  if (!shown.length || shown.length >= members.length) return '';
  const names = [...new Set(shown.map((m) => m.unit!))];
  return t('符合条件的：', 'Matches: ') + names.slice(0, 3).join(t('、', ', ')) + (names.length > 3 ? t(` 等 ${shown.length} 个`, ` and ${names.length - 3} more`) : '');
}
