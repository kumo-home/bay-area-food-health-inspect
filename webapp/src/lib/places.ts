import * as region from '#region';
import type { Estimate, EventType, Health, Inspection, Kind, Lookup, Place, RatedRow, RecentEvent, RecentItem, RecentResponse, Shop, Violation, VisitedPlace } from './types';
import { EVENT_TYPES, eventNames, eventOf, isLight } from './events';
import { bayToday, formatDate, isLive, windowStart } from './dates';
import { count, t } from './lang';
import { type RatedFacts, ratedLook, unstated } from './ratings';
import { serverText } from './server-text';

export { bayToday, formatDate, windowStart };

// Placard words where counties post colors, inspection results where they post ratings
export const label = (kind: Kind) => ({
  closure: region.rated ? t('关停', 'Closed') : t('红牌，关停', 'Red, closed'),
  conditional_pass: t('黄牌，有条件通过', 'Yellow, conditional pass'),
  unsatisfactory: t('不合格', 'Unsatisfactory'),
  noted: t('合格，但查到问题', 'Satisfactory, with a finding'),
  pass: region.rated ? t('合格', 'Satisfactory') : t('绿牌，通过', 'Green, pass'),
  unknown: region.rated ? t('没有结果', 'No result') : t('没有牌色结果', 'No placard result'),
})[kind];
export const short = (kind: Kind) => ({
  closure: region.rated ? t('关停', 'Closed') : t('红牌', 'Red'),
  conditional_pass: t('黄牌', 'Yellow'),
  unsatisfactory: t('不合格', 'Failed'),
  noted: t('合格', 'Passed'),
  pass: region.rated ? t('合格', 'Passed') : t('绿牌', 'Green'),
  unknown: t('无结果', 'None'),
})[kind];

/** A passed visit that found something serious is not a clean pass. Light findings leave it a pass. */
export const kindOf = (i: { result: Kind; types?: EventType[] }): Kind => (i.result === 'pass' && i.types?.some((x) => !isLight(x)) ? 'noted' : i.result);

const STATED = new RegExp(`\\b(${region.state}|USA)\\b`);
/** Complete address with ZIP, used in mini-cards and details. List shows only one line, can't fit all. */
export function fullAddress(p: Pick<Place, 'where' | 'zip'>, health?: Health | null): string {
  // If not in the list, use the official ZIP from the single-restaurant query. Google addresses end with
  // state and country, so they already have a ZIP.
  const zip = p.zip || (STATED.test(p.where) ? '' : zip5(health?.restaurant?.postal_code));
  return zip ? `${p.where}, ${region.state}\u00a0${zip}` : p.where; // No newline spaces; zip codes won't fall to next line
}
const zip5 = (code: string | null | undefined) => /^\d{5}/.exec(code ?? '')?.[0] ?? '';

export const points = (score: number) => t(`${score} 分`, `Score ${score}`);

/** Prefix estimates with ≈ and keep them separate from official scores. */
export function estimateText(e: Estimate): string {
  return `≈${e.score}${e.low !== e.high ? t(`（${e.low}–${e.high}）`, ` (${e.low}–${e.high})`) : ''}`;
}

/** Violation in small card: the inspection from the icon; if no date, the most recent inspection of the
 * same result. Severe violations first. Null if no details. */
export function mainViolations(inspections: Inspection[], kind: Kind, date?: string | null): { total: number; critical: number; top: Violation[] } | null {
  const same = inspections.filter((i) => kindOf(i) === kind || i.result === kind);
  const list = (same.find((i) => i.date === date) ?? same[0])?.violations;
  if (!list) return null;
  const top = [...list].sort((a, b) => Number(!!b.critical) - Number(!!a.critical)).filter((v) => v.description || v.code).slice(0, 2);
  return { total: list.length, critical: list.filter((v) => v.critical).length, top };
}

const KEEP = new Set(['BBQ', 'KBBQ', 'KFC', 'QFC', 'PCC', 'IHOP', 'LLC', 'USA', 'SF', 'SJ', 'II', 'III', 'IV', 'HL', 'IJ', 'JJ', 'DBA', 'LHCF', 'AMC', 'AFC', 'SJS', 'SJSU', 'DTSJ', 'DH', 'DX', 'XL', 'NE', 'NW', 'SE', 'SW']);
const SMALL = new Set(['of', 'the', 'and', 'at', 'in', 'de', 'la']);

/** Restaurant names and addresses from counties are often all caps; convert to title case for better
 * readability. Keep existing lowercase unchanged. */
export function readable(text: string): string {
  if (/\p{Ll}/u.test(text)) return text;
  return text.replace(/\p{Lu}[\p{Lu}'’]*/gu, (word, at: number) => {
    if (KEEP.has(word)) return word;
    const low = word.toLowerCase();
    if (/\d/.test(text[at - 1] ?? '') && /^(st|nd|rd|th)$/.test(low)) return low;
    if (SMALL.has(low) && /[\p{L}\d] $/u.test(text.slice(0, at))) return low;
    return low.replace(/^(mc(?=..)|[a-z]['’](?=..))?(\p{Ll})/u, (_, head: string | undefined, first: string) => (head ? head[0]!.toUpperCase() + head.slice(1) : '') + first.toUpperCase());
  });
}

/** All historical data updates once per day, so the latest 90 days use the current list; older data
 * uses historical records. */
export function mergeHistory(recent: RecentResponse | null, all: RecentResponse | null): RecentItem[] {
  if (!recent || !all) return (recent ?? all)?.items ?? [];
  const out = new Map(recent.items.map((it) => [it.id, it]));
  for (const it of all.items) {
    const older = it.events.filter((e) => (e.date ?? '') < recent.since);
    if (!older.length) continue;
    const now = out.get(it.id);
    out.set(it.id, now ? { ...now, events: [...now.events, ...older] } : { ...it, events: older });
  }
  return [...out.values()];
}

/** Follow-up checks: none, passed later, no pass record seen */
export type Later = 'all' | 'passed' | 'open';

export interface RecentFilter {
  days: number | null;
  closureOnly: boolean;
  later: Later;
  /** Event view: show violation types as icons, don't show scores */
  events?: boolean;
}

const eventSummary = (types: EventType[], date: string | null, today?: Date) => `${eventNames(types)} · ${formatDate(date, today)}`;

/** Visits with nothing but light findings or paperwork stay out until such a type is picked. */
export const shownTypes = (picked: EventType[]) => (region.rated && !picked.length ? EVENT_TYPES.filter((x) => !isLight(x)) : picked);

const address = (street: string | null, city: string | null) => [street, city].filter(Boolean).map((x) => readable(x!)).join(', ');

/** Score view of a rated county: every shop. Rows leave out the start of the shop number, which is the
 * county for all of them. */
export function ratedPlaces(county: string, rows: RatedRow[], raw: boolean, today = bayToday()): Place[] {
  return [...rows].sort((a, b) => (b[10] ?? '').localeCompare(a[10] ?? '')).map(([id, name, street, city, zip, lat, lng, rating, points, pointsDate, last, lastResult, found, , type]) => ({
    ...ratedLook({ rating, points, pointsDate, last, lastResult, unstated: found[0]?.[0] === last && unstated(lastResult, found[0][2]) }, raw, today), key: `${county}:${id}`, id: `${county}:${id}`, name: readable(name), where: address(street, city), zip, county, lat, lng, approx: false, type, last,
    guess: false, passedOn: null, past: false, warning: lat == null ? t('没有坐标，只在列表里显示', 'No coordinates, shown in the list only') : '', link: '', candidates: [],
  }));
}

/** Event view of a rated county: shops where some inspection found something */
export const ratedItems = (county: string, rows: RatedRow[]): RecentItem[] => rows.flatMap(([id, name, street, city, zip, lat, lng, , , , , , found, passedOn, type]) => (found.length ? [{
  id: `${county}:${id}`, county, name, address: street, city, postal_code: zip, lat, lng, approx: false, link: '', passed_on: passedOn, type,
  events: found.map(([date, result, , types]) => ({ date, result: kindOf({ result, types }), score: null, types })),
}] : []));

/** When a type is selected, show only restaurants with at least one inspection of that type. Display
 * the most recent inspection for that type, with the selected type shown first. Color, date, order,
 * and red-flag status follow the most recent inspection of the selected type. closures: a closure counts
 * whatever was found, for when the user asked for closures and picked no type. */
export function filterEvents(places: Place[], picked: EventType[], today = bayToday(), closures = false): Place[] {
  if (!picked.length) return places;
  const out = places.flatMap((p) => {
    const [hit] = (p.event?.visits ?? []).filter((v) => (closures && v.result === 'closure') || v.types.some((x) => picked.includes(x))).sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
    if (!hit) return [];
    const known = hit.types.find((x) => picked.includes(x));
    const front = known ?? hit.types[0]!;
    // A closure with nothing but light findings shows them: there is nothing else to show.
    const shown = (list: EventType[]) => [...new Set([front, ...list])].filter((x) => !isLight(x) || picked.includes(x) || (!known && hit.types.includes(x)));
    const passedOn = region.rated && (p.passedOn ?? '') <= (hit.date ?? '') ? null : p.passedOn; // The pass can be this visit
    return [{ ...p, kind: hit.result, tag: short(hit.result), summary: eventSummary(shown(hit.types), hit.date, today), event: { ...p.event!, types: shown([...hit.types, ...p.event!.types]), date: hit.date, live: p.event!.live && hit === p.event!.visits[0] }, passedOn, ...(p.old !== undefined && { old: !passedOn && !isLive(hit.date, today) }), ...(hit.result === 'pass' && { extra: t('检查合格，只有较轻的问题', 'Passed, minor problems only') }) }];
  });
  return out.sort((a, b) => (b.event.date ?? '').localeCompare(a.event.date ?? ''));
}

export function recentPlaces(items: RecentItem[], filter: RecentFilter, today = bayToday()): Place[] {
  const since = windowStart(filter.days, today);
  const out: { place: Place; date: string }[] = [];
  for (const it of items) {
    const events = it.events.filter((e) => (e.date ?? '') >= since);
    const top = events[0];
    if (!top) continue;
    const closure = filter.closureOnly && events.find((e) => e.result === 'closure');
    if (filter.closureOnly && !closure) continue;
    if (filter.later !== 'all' && (filter.later === 'passed') !== !!it.passed_on) continue;
    const event = filter.events ? eventOf(events, !it.passed_on && top.result !== 'pass' && isLive(top.date, today)) : undefined;
    const problems = events.filter((e) => e.result !== 'pass').length;
    const old = region.rated && !it.passed_on && !isLive(top.date, today);
    out.push({
      date: top.date ?? '',
      place: {
        key: it.id,
        id: it.id,
        name: readable(it.name),
        where: [it.address, it.city].filter(Boolean).map((x) => readable(x!)).join(', '),
        zip: zip5(it.postal_code),
        county: it.county,
        lat: it.lat,
        lng: it.lng,
        approx: it.approx,
        kind: top.result,
        badge: top.score == null || filter.events ? '' : String(Math.round(top.score)),
        guess: false,
        passedOn: it.passed_on,
        past: false,
        tag: short(top.result),
        summary: event ? eventSummary(event.visits[0]!.types, top.date, today) : [formatDate(top.date, today), top.score == null ? '' : points(top.score)].filter(Boolean).join(' · '),
        extra: closure && closure !== top ? t(`${formatDate(closure.date, today)} 曾关停`, `Closed on ${formatDate(closure.date, today)}`)
          : old ? t('已过 90 天，之后没有合格记录', 'Over 90 days ago, no pass on record since')
          : problems > 1 ? region.rated ? t(`${filter.days === null ? '一年内' : '这段时间'}共 ${problems} 次查到问题`, `Problems in ${problems} inspections ${filter.days === null ? 'in a year' : 'in this period'}`)
            : t(`${filter.days === null ? '' : '这段时间'}共 ${problems} 次黄/红牌`, `${problems} yellow/red results${filter.days === null ? '' : ' in this period'}`) : '',
        warning: it.lat == null ? t('没有坐标，只在列表里显示', 'No coordinates, shown in the list only') : '',
        link: it.link,
        candidates: [],
        ...(event && { event }),
        ...(region.rated && { old, type: it.type }),
      },
    });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date)).map((x) => x.place);
}

/** Stores in shared link may not be on current list (e.g., recently green placards). Use its own
 * inspection records to build store data. Return null if not found. */
export function linkedPlace(id: string, h: Health, today = bayToday(), events = false, raw = false): Place | null {
  const r = h.restaurant;
  if (!r?.name) return null;
  const last = h.inspections[0];
  const { latitude: lat, longitude: lng } = r;
  const located = !!lat && !!lng;
  return {
    key: id,
    id,
    name: readable(r.name),
    where: [r.address, r.city].map((x) => readable(x?.trim() ?? '')).filter(Boolean).join(', '),
    zip: zip5(r.postal_code),
    county: r.county ?? '',
    lat: located ? lat : null,
    lng: located ? lng : null,
    approx: !!h.approx,
    kind: last?.result ?? 'unknown',
    badge: last?.score == null ? '' : String(Math.round(last.score)),
    guess: false,
    passedOn: null,
    past: last?.result === 'pass' && h.inspections.some(isProblem),
    tag: last ? short(last.result) : '',
    summary: last ? [formatDate(last.date, today), last.score == null ? '' : points(last.score)].filter(Boolean).join(' · ')  : h.status === 'loading' ? '' : t('没有检查记录。', 'No inspections on record.'),
    extra: '',
    warning: located || h.status === 'loading' ? '' : t('官方没有给出坐标，地图上不显示', 'No official coordinates, so it is not on the map'),
    link: h.source_links[0]?.url ?? '',
    candidates: [],
    ...(region.rated && last && ratedLook(ratedFacts(h), raw, today)),
    ...(events && last && asEvent(h.inspections.filter(hasEvent), h.inspections, today)),
  };
}

export const isProblem = (i: { result: Kind; types?: EventType[] }) => i.result === 'closure' || i.result === 'conditional_pass' || i.result === 'unsatisfactory' || kindOf(i) === 'noted';
/** Visits the event view can show: problems, and passes with light findings */
const hasEvent = (i: Inspection) => isProblem(i) || !!i.types;

/** Educational visits have no points and no result. */
const isVisit = (i: Inspection) => !/^education/i.test(i.type ?? '');

/** The same facts as in the county list, taken from one shop's full history */
export function ratedFacts(h: Health): RatedFacts {
  const visits = h.inspections.filter(isVisit);
  const last = visits[0] ?? h.inspections[0];
  const routine = visits.find((i) => /^routine/i.test(i.type ?? '') && i.penalty_points != null && !unstated(i.result, i.penalty_points));
  return { rating: h.restaurant?.rating, points: routine?.penalty_points, pointsDate: routine?.date, last: last?.date, lastResult: last?.result ?? 'unknown', unstated: !!last && unstated(last.result, last.penalty_points) };
}

/** For off-list restaurants, show the latest yellow or red findings as historical if a later inspection
 * passed. Fall back to placard color when there are no such findings. */
function asEvent(problems: RecentEvent[], seen: { result: Kind; date: string | null; types?: EventType[] }[], today: Date): Partial<Place> {
  const found = problems.map((x) => ({ ...x, result: kindOf(x) }));
  const front = found.find((x) => x.result !== 'pass') ?? found[0];
  const since = front?.date ?? '9';
  // Rated shops can have visits without a result after the pass.
  const passed = region.rated ? seen.find((i) => kindOf(i) === 'pass' && (i.date ?? '') > since) : seen[0]?.result === 'pass' && (seen[0].date ?? '') > since ? seen[0] : undefined;
  const passedOn = passed?.date ?? null;
  const event = eventOf(found, !passedOn && front?.result !== 'pass' && isLive(front?.date ?? null, today));
  const top = event?.visits[0];
  // Without a finding, a rated shop keeps its result but not its rating color: this view is about problems.
  if (!top) return { badge: '', guess: false, ...(region.rated && { ...NO_RATING, tag: short(seen[0]?.result ?? 'unknown') }) };
  return { event, ...(region.rated && { ...NO_RATING, old: !passedOn && !isLive(top.date, today) }), kind: top.result, badge: '', guess: false, past: false, tag: short(top.result), summary: eventSummary(top.types, top.date, today), passedOn };
}

const NO_RATING = { sign: undefined, alert: undefined, extra: '' };

/** Violations found in a restaurant's full inspection history */
export function eventsIn(h: Health, today = bayToday()): Partial<Place> {
  return h.inspections[0] ? asEvent(h.inspections.filter(hasEvent), h.inspections, today) : {};
}

/** Use the registered location while waiting for the inspection history after a search selection. */
export const openingHealth = (s: Shop): Health => ({
  status: 'loading', message: null, inspections: [], source_links: [],
  restaurant: { name: s.name, address: s.address, city: s.city, postal_code: s.zip, county: s.county, latitude: s.lat, longitude: s.lng },
});

/** Official doesn't provide coordinates or address-based estimates, so using those in the tips instead. */
export function withPoint(h: Health, s: Shop): Health {
  const r = h.restaurant;
  return !r || (r.latitude && r.longitude) || !s.lat || !s.lng ? h : { ...h, approx: true, restaurant: { ...r, latitude: s.lat, longitude: s.lng } };
}

const FAILED = new Set(['error', 'source_unavailable']);
export const lookupFailed = (h: Lookup | undefined) => !!h && FAILED.has(h.status);
export const needsLookup = (h: Lookup | undefined) => !h || lookupFailed(h);
/** Contra Costa doesn't allow bulk queries; it skips multiple restaurants at once and requires
 * individual checks. */
const skippedCounty = (h: Lookup | undefined) => h?.status === 'skipped' && h.county === 'contra_costa';

const noResult = (status: string): string | undefined => ({
  not_found: t('按地址和店名都没找到登记，不代表没检查过', 'No registration found by address or name. It may still have been inspected'),
  no_inspections: t('公开数据里没有检查记录', 'No inspections in the public data'),
  unsupported_county: t('这个地区还不支持', 'This area is not supported yet'),
  unknown_city: t('认不出这个城市', 'City not recognized'),
} as Record<string, string>)[status];

export function visitedPlaces(places: VisitedPlace[], results: ReadonlyMap<string, Lookup>, problemsOnly: boolean, estimates = true, today = bayToday(), events = false, raw = false): Place[] {
  const out: Place[] = [];
  for (const p of places) {
    const h = results.get(p.key);
    const ok = h?.status === 'ok';
    const problems = (ok && h.problems) || 0;
    if (problemsOnly && !problems) continue;
    const base = {
      key: p.key,
      name: readable(p.name),
      where: p.address, // Address already includes ZIP code
      zip: '',
      lat: p.lat,
      lng: p.lng,
      approx: false,
      passedOn: null,
      county: h?.county ?? '',
      link: h?.link ?? '',
      candidates: h?.candidates ?? [],
    };
    if (!ok) {
      const alone = skippedCounty(h);
      const other = h?.candidates?.length;
      const note = serverText(h?.note ?? '');
      const text = other ? t(`没找到同名登记，有 ${other} 家可能的门店，点开核对`, `No exact name match. Open to check ${count(other, 'possible place')}`) : !h ? p.visits ? t(`去过 ${p.visits} 次`, `Visited ${count(p.visits, 'time')}`) : t('还没查检查记录', 'Inspections not checked yet') : alone ? t('还没查，这个县要一家一家查', 'Not checked yet. This county is checked one place at a time') : noResult(h.status) ?? (h.status === 'skipped' || h.status === 'ambiguous' ? note : '');
      out.push({ ...base, ask: lookupFailed(h) ? 'again' : !h || alone ? 'first' : undefined, id: null, kind: 'unknown', badge: '', guess: false, past: false, extra: '', tag: '', warning: other ? note : '', summary: text || t('暂时查不到，稍后再试', 'Not available right now, try again later') });
      continue;
    }
    const kind = h.result ?? 'unknown';
    const est = estimates && h.score == null && h.estimate?.score != null ? h.estimate : null;
    // Retest has no score. Scores are not from this inspection; only the date is noted in text, not in the icon.
    const onDay = (d: string | null | undefined) => (d === h.date ? '' : t(`（${formatDate(d, today)}）`, ` (${formatDate(d, today)})`));
    const score = h.score != null ? `${points(h.score)}${onDay(h.score_date)}` : est ? `${t('估算', 'Estimate')} ${estimateText(est)}${onDay(h.estimate_date)}` : '';
    const guess = !!est && h.estimate_date === h.date;
    out.push({
      ...base,
      id: h.id ?? null,
      kind,
      badge: h.score != null && h.score_date === h.date ? String(Math.round(h.score)) : guess ? `≈${est.score}` : '',
      guess,
      past: kind === 'pass' && problems > 0,
      tag: short(kind),
      summary: [formatDate(h.date, today), score].filter(Boolean).join(' · '),
      extra: problems ? t(`最近 ${h.checked} 次检查里有 ${problems} 次黄/红牌`, `${problems} of the last ${h.checked} inspections were yellow or red`) : '',
      warning: p.id ? '' : serverText(h.note ?? ''), // IDs are user-selected, no need to repeat for each restaurant
      ...(region.rated && ratedLook({ rating: h.rating, points: h.points, pointsDate: h.points_date, last: h.date, lastResult: kind, unstated: h.unstated }, raw, today)),
      ...(events && asEvent(h.events ?? [], [{ result: kind, date: h.date ?? null }], today)),
    });
  }
  return out;
}

export type ScoreOrder = 'high' | 'low';

/** Same scores keep their order. Shops without a score come last either way. */
export function byScore(places: Place[], order: ScoreOrder): Place[] {
  const sign = order === 'high' ? -1 : 1;
  return [...places].sort((a, b) => (a.score == null || b.score == null ? Number(a.score == null) - Number(b.score == null) : sign * (a.score - b.score)));
}

/** Offset coincident markers so each restaurant in a mall can be selected. */
export function spread(places: Place[]): { place: Place; lng: number; lat: number }[] {
  const seen = new Map<string, number>();
  return places.flatMap((place) => {
    if (place.lat == null || place.lng == null) return [];
    const spot = `${place.lat.toFixed(4)},${place.lng.toFixed(4)}`;
    const n = seen.get(spot) ?? 0;
    seen.set(spot, n + 1);
    const d = n ? 0.00016 * Math.sqrt(n) : 0;
    return [{ place, lat: place.lat + d * Math.sin(n * 2.4), lng: place.lng + d * Math.cos(n * 2.4) }];
  });
}
