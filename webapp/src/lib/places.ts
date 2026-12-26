import type { Estimate, EventType, Health, Inspection, Kind, Lookup, Place, RecentEvent, RecentItem, RecentResponse, Shop, Violation, VisitedPlace } from './types';
import { eventNames, eventOf } from './events';
import { count, lang, t } from './lang';
import { serverText } from './server-text';

export const label = (kind: Kind) => ({
  closure: t('红牌，关停', 'Red, closed'),
  conditional_pass: t('黄牌，有条件通过', 'Yellow, conditional pass'),
  pass: t('绿牌，通过', 'Green, pass'),
  unknown: t('没有牌色结果', 'No placard result'),
})[kind];
export const short = (kind: Kind) => ({ closure: t('红牌', 'Red'), conditional_pass: t('黄牌', 'Yellow'), pass: t('绿牌', 'Green'), unknown: t('无结果', 'None') })[kind];

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const pacific = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' });

/** Use Bay Area calendar dates so browser time zones cannot shift an inspection by one day. */
export function bayToday(now = new Date()): Date {
  const parts = Object.fromEntries(pacific.formatToParts(now).map(({ type, value }) => [type, value]));
  return new Date(Number(parts.year), Number(parts.month) - 1, Number(parts.day), 12);
}

// Building the formatter is much slower; with thousands of dates in history, build it once.
const english = {
  short: new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }),
  full: new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
};

/** null days means no time limit */
export function windowStart(days: number | null, today = bayToday()): string {
  return days === null ? '' : iso(new Date(today.getFullYear(), today.getMonth(), today.getDate() - days + 1));
}

export function formatDate(date: string | null | undefined, today = bayToday()): string {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(date ?? '');
  if (!m) return t('日期不明', 'Date unknown');
  const thisYear = Number(m[1]) === today.getFullYear();
  if (lang() === 'en') return english[thisYear ? 'short' : 'full'].format(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  const day = `${Number(m[2])}月${Number(m[3])}日`;
  return thisYear ? day : `${m[1]}年${day}`;
}

/** Complete address with ZIP, used in mini-cards and details. List shows only one line, can't fit all. */
export function fullAddress(p: Pick<Place, 'where' | 'zip'>, health?: Health | null): string {
  // If not in the list, use the official ZIP from the single-restaurant query. Google addresses end with
  // state and country, so they already have a ZIP.
  const zip = p.zip || (/\b(CA|USA)\b/.test(p.where) ? '' : zip5(health?.restaurant?.postal_code));
  return zip ? `${p.where}, CA\u00a0${zip}` : p.where; // No newline spaces; zip codes won't fall to next line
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
  const same = inspections.filter((i) => i.result === kind);
  const list = (same.find((i) => i.date === date) ?? same[0])?.violations;
  if (!list) return null;
  const top = [...list].sort((a, b) => Number(!!b.critical) - Number(!!a.critical)).filter((v) => v.description || v.code).slice(0, 2);
  return { total: list.length, critical: list.filter((v) => v.critical).length, top };
}

const KEEP = new Set(['BBQ', 'KBBQ', 'KFC', 'IHOP', 'LLC', 'USA', 'SF', 'SJ', 'II', 'III', 'IV', 'HL', 'IJ', 'JJ', 'DBA', 'LHCF', 'AMC', 'AFC', 'SJS', 'SJSU', 'DTSJ', 'DH', 'DX', 'XL', 'NE', 'NW', 'SE', 'SW']);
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

/** When a type is selected, show only restaurants with at least one inspection of that type. Display
 * the most recent inspection for that type, with the selected type shown first. Color, date, order,
 * and red-flag status follow the most recent inspection of the selected type. */
export function filterEvents(places: Place[], picked: EventType[], today = bayToday()): Place[] {
  if (!picked.length) return places;
  const out = places.flatMap((p) => {
    const hit = p.event?.visits.find((v) => v.types.some((x) => picked.includes(x)));
    if (!hit) return [];
    const front = hit.types.find((x) => picked.includes(x))!;
    const types = [...new Set([front, ...hit.types, ...p.event!.types])];
    return [{ ...p, kind: hit.result, tag: short(hit.result), summary: eventSummary([front, ...hit.types.filter((x) => x !== front)], hit.date, today), event: { ...p.event!, types, date: hit.date, live: p.event!.live && hit === p.event!.visits[0] } }];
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
    const event = filter.events ? eventOf(events, !it.passed_on && isLive(top.date, today)) : undefined;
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
          : events.length > 1 ? t(`${filter.days === null ? '' : '这段时间'}共 ${events.length} 次黄/红牌`, `${events.length} yellow/red results${filter.days === null ? '' : ' in this period'}`) : '',
        warning: it.lat == null ? t('没有坐标，只在列表里显示', 'No coordinates, shown in the list only') : '',
        link: it.link,
        candidates: [],
        ...(event && { event }),
      },
    });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date)).map((x) => x.place);
}

/** Stores in shared link may not be on current list (e.g., recently green placards). Use its own
 * inspection records to build store data. Return null if not found. */
export function linkedPlace(id: string, h: Health, today = bayToday(), events = false): Place | null {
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
    ...(events && last && asEvent(h.inspections.filter(isProblem), last.result, last.date, today)),
  };
}

/** Old inspections don't count anymore: might just be missing follow-up checks in public data */
const isLive = (date: string | null, today: Date) => (date ?? '') >= windowStart(90, today);
const isProblem = (i: { result: Kind }) => i.result === 'closure' || i.result === 'conditional_pass';

/** For off-list restaurants, show the latest yellow or red findings as historical if a later inspection
 * passed. Fall back to placard color when there are no such findings. */
function asEvent(found: RecentEvent[], result: Kind, date: string | null | undefined, today: Date): Partial<Place> {
  const passedOn = result === 'pass' && date && date > (found[0]?.date ?? '9') ? date : null;
  const event = eventOf(found, !passedOn && isLive(found[0]?.date ?? null, today));
  const top = event?.visits[0];
  if (!top) return { badge: '', guess: false };
  return { event, kind: top.result, badge: '', guess: false, past: false, tag: short(top.result), summary: eventSummary(top.types, top.date, today), passedOn };
}

/** Violations found in a restaurant's full inspection history */
export function eventsIn(h: Health, today = bayToday()): Partial<Place> {
  const last = h.inspections[0];
  return last ? asEvent(h.inspections.filter(isProblem), last.result, last.date, today) : {};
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

export function visitedPlaces(places: VisitedPlace[], results: ReadonlyMap<string, Lookup>, problemsOnly: boolean, estimates = true, today = bayToday(), events = false): Place[] {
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
      ...(events && asEvent(h.events ?? [], kind, h.date, today)),
    });
  }
  return out;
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
