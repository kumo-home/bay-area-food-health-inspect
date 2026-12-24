import type { Estimate, Health, Inspection, Kind, Lookup, Place, RecentItem, RecentResponse, Violation, VisitedPlace } from './types';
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

/** days 为 null 时不限时间 */
export function windowStart(days: number | null, today = new Date()): string {
  return days === null ? '' : iso(new Date(today.getFullYear(), today.getMonth(), today.getDate() - days + 1));
}

export function formatDate(date: string | null | undefined, today = new Date()): string {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(date ?? '');
  if (!m) return t('日期不明', 'Date unknown');
  const thisYear = Number(m[1]) === today.getFullYear();
  if (lang() === 'en') return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: thisYear ? undefined : 'numeric' });
  const day = `${Number(m[2])}月${Number(m[3])}日`;
  return thisYear ? day : `${m[1]}年${day}`;
}

/** 带邮编的完整地址，用在小卡片和明细里。列表只有一行，放不下 */
export function fullAddress(p: Pick<Place, 'where' | 'zip'>, health?: Health | null): string {
  // 名单里没有时，用单店查询带回来的官方邮编。Google 的地址以州名和国名结尾，本来就有邮编
  const zip = p.zip || (/\b(CA|USA)\b/.test(p.where) ? '' : zip5(health?.restaurant?.postal_code));
  return zip ? `${p.where}, CA\u00a0${zip}` : p.where; // 不换行空格，邮编不会单独掉到下一行
}
const zip5 = (code: string | null | undefined) => /^\d{5}/.exec(code ?? '')?.[0] ?? '';

export const points = (score: number) => t(`${score} 分`, `Score ${score}`);

/** 估算分始终带 ≈，不和官方分数混在一起 */
export function estimateText(e: Estimate): string {
  return `≈${e.score}${e.low !== e.high ? t(`（${e.low}–${e.high}）`, ` (${e.low}–${e.high})`) : ''}`;
}

/** 小卡片里的违规：取和图标同一种结果的最近一次检查，严重的排前面。没有明细时为 null */
export function mainViolations(inspections: Inspection[], kind: Kind): { total: number; critical: number; top: Violation[] } | null {
  const list = inspections.find((i) => i.result === kind)?.violations;
  if (!list) return null;
  const top = [...list].sort((a, b) => Number(!!b.critical) - Number(!!a.critical)).filter((v) => v.description || v.code).slice(0, 2);
  return { total: list.length, critical: list.filter((v) => v.critical).length, top };
}

const KEEP = new Set(['BBQ', 'KBBQ', 'KFC', 'IHOP', 'LLC', 'USA', 'SF', 'SJ', 'II', 'III', 'IV', 'HL', 'IJ', 'JJ', 'DBA', 'LHCF', 'AMC', 'AFC', 'SJS', 'SJSU', 'DTSJ', 'DH', 'DX', 'XL', 'NE', 'NW', 'SE', 'SW']);
const SMALL = new Set(['of', 'the', 'and', 'at', 'in', 'de', 'la']);

/** 县里登记的店名和地址常常全是大写，改成首字母大写好读一些。本来就有小写的不动 */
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

/** 全部历史一天才更新一次，所以最近 90 天以新名单为准，更早的才用历史 */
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

export interface RecentFilter {
  days: number | null;
  closureOnly: boolean;
  hidePassed: boolean;
}

export function recentPlaces(items: RecentItem[], filter: RecentFilter, today = new Date()): Place[] {
  const since = windowStart(filter.days, today);
  const out: { place: Place; date: string }[] = [];
  for (const it of items) {
    const events = it.events.filter((e) => (e.date ?? '') >= since);
    const top = events[0];
    if (!top) continue;
    if (filter.closureOnly && !events.some((e) => e.result === 'closure')) continue;
    if (filter.hidePassed && it.passed_on) continue;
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
        badge: top.score == null ? '' : String(Math.round(top.score)),
        guess: false,
        passedOn: it.passed_on,
        past: false,
        tag: short(top.result),
        summary: [formatDate(top.date, today), top.score == null ? '' : points(top.score)].filter(Boolean).join(' · '),
        extra: events.length > 1 ? t(`${filter.days === null ? '' : '这段时间'}共 ${events.length} 次黄/红牌`, `${events.length} yellow/red results${filter.days === null ? '' : ' in this period'}`) : '',
        warning: it.lat == null ? t('没有坐标，只在列表里显示', 'No coordinates, shown in the list only') : '',
        link: it.link,
        candidates: [],
      },
    });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date)).map((x) => x.place);
}

const FAILED = new Set(['error', 'source_unavailable']);
export const lookupFailed = (h: Lookup | undefined) => !!h && FAILED.has(h.status);
export const needsLookup = (h: Lookup | undefined) => !h || lookupFailed(h);

const noResult = (status: string): string | undefined => ({
  not_found: t('按地址和店名都没找到登记，不代表没检查过', 'No registration found by address or name. It may still have been inspected'),
  no_inspections: t('公开数据里没有检查记录', 'No inspections in the public data'),
  unsupported_county: t('这个地区还不支持', 'This area is not supported yet'),
  unknown_city: t('认不出这个城市', 'City not recognized'),
} as Record<string, string>)[status];

export function visitedPlaces(places: VisitedPlace[], results: ReadonlyMap<string, Lookup>, problemsOnly: boolean, estimates = true, today = new Date()): Place[] {
  const out: Place[] = [];
  for (const p of places) {
    const h = results.get(p.key);
    const ok = h?.status === 'ok';
    const problems = (ok && h.problems) || 0;
    if (problemsOnly && !problems) continue;
    const base = {
      key: p.key,
      name: p.name,
      where: p.address, // Google 的地址里已经带邮编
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
      const other = h?.candidates?.length;
      const note = serverText(h?.note ?? '');
      const text = other ? t(`没找到同名登记，有 ${other} 家可能的门店，点开核对`, `No exact name match. Open to check ${count(other, 'possible place')}`) : !h ? t(`去过 ${p.visits} 次`, `Visited ${count(p.visits, 'time')}`) : noResult(h.status) ?? (h.status === 'skipped' || h.status === 'ambiguous' ? note : '');
      out.push({ ...base, id: null, kind: 'unknown', badge: '', guess: false, past: false, extra: '', tag: '', warning: other ? note : '', summary: text || t('暂时查不到，稍后再试', 'Not available right now, try again later') });
      continue;
    }
    const kind = h.result ?? 'unknown';
    const est = estimates && h.score == null && h.estimate?.score != null ? h.estimate : null;
    // 复查没有分数。分数不是这一次的，就只在文字里写明日期，不放进图标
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
      warning: serverText(h.note ?? ''),
    });
  }
  return out;
}

/** 同一商场的店坐标常常一样，稍微错开才点得到 */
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
