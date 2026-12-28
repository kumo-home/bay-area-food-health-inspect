import * as region from '#region';
import { t } from './lang';
import type { EventType, Kind, Place, PlaceEvent, RecentEvent } from './types';

/** The types this region's records can tell apart, most serious first. Same order as in server/events.py */
export const EVENT_TYPES: EventType[] = region.rated
  ? ['sewage', 'pest', 'water', 'sick', 'hands', 'bare', 'cooling', 'hot', 'room', 'cook', 'cross', 'cold', 'spoiled', 'source', 'chemical', 'produce', 'sink', 'advisory', 'thermo', 'plumbing', 'exposed', 'dishes', 'waste', 'permit', 'unstated', 'other']
  : ['sewage', 'roach', 'rodent', 'pest', 'fly', 'water', 'food', 'temp', 'permit', 'sanitize', 'hands', 'other'];

/** Hidden until picked. A visit that found nothing else still counts as a pass (LIGHT in server/events.py). */
const LIGHT: EventType[] = region.rated ? ['plumbing', 'exposed', 'dishes', 'waste', 'permit'] : [];
export const isLight = (type: EventType) => LIGHT.includes(type);

/** How to group by category? Only one group per category. */
export const EVENT_GROUPS = (): [string, EventType[]][] => region.rated ? [
  [t('环境', 'Site'), ['sewage', 'pest', 'water']],
  [t('员工', 'Staff'), ['sick', 'hands', 'bare', 'sink']],
  [t('温度', 'Temp.'), ['cooling', 'hot', 'room', 'cook', 'cold', 'thermo']],
  [t('食物', 'Food'), ['cross', 'spoiled', 'source', 'chemical', 'produce', 'advisory']],
  [t('较轻', 'Minor'), LIGHT],
  [t('其他', 'Other'), ['unstated', 'other']],
] : [
  [t('虫鼠害', 'Pests'), ['roach', 'rodent', 'fly', 'pest']],
  [t('水', 'Water'), ['sewage', 'water']],
  [t('食物', 'Food'), ['food', 'temp']],
  [t('卫生', 'Hygiene'), ['sanitize', 'hands']],
  [t('其他', 'Other'), ['permit', 'other']],
];

export const eventName = (type: EventType) => ({
  sewage: t('污水', 'Sewage'),
  roach: t('蟑螂', 'Cockroaches'),
  rodent: t('老鼠或鼠粪', 'Rodents or droppings'),
  pest: region.rated ? t('虫鼠或防护', 'Pests or entry points') : t('虫鼠', 'Pests'),
  fly: t('飞虫', 'Flies'),
  water: region.rated ? t('水源', 'Water source') : t('供水或热水', 'Water supply'),
  food: t('食物不安全', 'Unsafe food'),
  temp: t('食物温度', 'Food temperature'),
  permit: region.rated ? t('证照文书', 'Paperwork') : t('证照或欠费', 'Permit or fees'),
  sanitize: t('清洁消毒', 'Sanitizing'),
  hands: region.rated ? t('没按要求洗手', 'Handwashing') : t('洗手卫生', 'Hand hygiene'),
  sick: t('带病上班', 'Working while ill'),
  bare: t('徒手碰食物', 'Bare-hand contact'),
  sink: t('洗手池', 'Hand sinks'),
  cooling: t('冷却不当', 'Improper cooling'),
  hot: t('热食不够热', 'Hot food not hot enough'),
  room: t('常温存放', 'Left at room temperature'),
  cook: t('加热不够', 'Not heated through'),
  cold: t('冷藏不够冷', 'Cold food not cold enough'),
  thermo: t('温度计', 'Thermometers'),
  cross: t('交叉污染', 'Cross-contamination'),
  spoiled: t('变质或没标日期', 'Spoiled or undated food'),
  source: t('食材来源', 'Food source'),
  chemical: t('化学品', 'Chemicals'),
  produce: t('蔬果没洗净', 'Unwashed produce'),
  advisory: t('生食提示', 'Raw food notice'),
  plumbing: t('水管', 'Plumbing'),
  exposed: t('存放防护', 'Food left unprotected'),
  dishes: t('洗碗消毒', 'Dishwashing'),
  waste: t('厕所和垃圾', 'Toilets and garbage'),
  unstated: t('原因未公开', 'Reason not published'),
  other: t('其他', 'Other'),
})[type];

/** Items from the official inspection checklist are listed in the legend. */
export const eventHint = (type: EventType) => ({
  sewage: region.rated ? t('污水或废水没有正确排放', 'Sewage or wastewater not properly disposed of') : t('污水倒灌或排不掉', 'Wastewater backing up or not draining'),
  roach: t('检查员写明见到蟑螂，死的也算', 'Seen by the inspector, dead ones included'),
  rodent: t('见到老鼠或鼠粪', 'Rodents or their droppings seen'),
  pest: region.rated ? t('见到虫鼠，或门窗没有防护，官方不分开写', 'Pests seen, or doors and windows left unprotected. The county does not say which') : t('官方没写明是哪一种', 'The record does not say which kind'),
  fly: t('苍蝇、果蝇等', 'House flies, gnats and similar'),
  water: region.rated ? t('水或冰不是来自合格来源', 'Water or ice not from an approved source') : t('停水、没有热水或水温不够', 'No water, no hot water or not hot enough'),
  food: t('变质、受污染或来源不明', 'Spoiled, contaminated or from an unapproved source'),
  temp: t('冷藏、保温、冷却或加热不合格', 'Cold or hot holding, cooling or cooking'),
  permit: region.rated ? t('食品从业证、负责人资格、许可证和书面计划', 'Food worker cards, manager training, permits and written plans') : t('没有许可证或没缴费，和卫生无关', 'No permit or unpaid fees, not a hygiene finding'),
  sanitize: t('餐具、砧板等接触食物的表面', 'Utensils, boards and other food surfaces'),
  hands: region.rated ? t('员工该洗手时没洗，或洗得不对', 'Hands not washed when required, or not properly') : t('洗手、手套、洗手池', 'Handwashing, gloves and hand sinks'),
  sick: t('生病员工的处理或上报不合规定', 'Ill workers not handled or reported as required'),
  bare: t('直接用手拿即食食品', 'Ready-to-eat food touched with bare hands'),
  sink: t('洗手池缺用品、被挡住或不能用', 'Hand sinks not usable or missing supplies'),
  cooling: t('熟食放凉的方法不对', 'Hot food not cooled the right way'),
  hot: t('热藏低于 135°F（57°C）', 'Hot holding below 135°F'),
  room: t('易坏的食物放在室温下，没有按时间管理', 'Perishable food at room temperature without time control'),
  cook: t('没煮到规定温度，或重新加热不到位', 'Not cooked or reheated to the required temperature'),
  cold: t('冷藏高于 41°F（5°C）', 'Cold holding above 41°F'),
  thermo: t('没有准确的温度计，或没拿来量', 'No accurate thermometer, or not used'),
  cross: t('生熟没分开，或接触食物的表面没清洁消毒', 'Raw and ready-to-eat food not separated, or food surfaces not sanitized'),
  spoiled: t('食物状况不好、没妥善处理，或该标日期的没标', 'Food in poor condition, not disposed of, or missing a required date'),
  source: t('来源不合格，贝类没有标识，或生吃的鱼没按规定处理', 'Unapproved source, untagged shellfish, or fish not treated for parasites'),
  chemical: t('清洁剂等有毒物质的标识、存放或使用不对', 'Cleaners and other toxic items mislabeled, misplaced or misused'),
  produce: t('蔬菜水果清洗不到位', 'Fruit and vegetables not washed properly'),
  advisory: t('供应生食或半熟食物，但没写消费提示', 'Raw or undercooked food served without a consumer advisory'),
  plumbing: t('管道、防回流或排水', 'Pipes, backflow protection or drains'),
  exposed: t('运送、备餐、存放或陈列时没防住污染', 'Not protected during delivery, preparation, storage or display'),
  dishes: t('洗碗设施、消毒液，或接触食物的表面不干净', 'Dishwashing equipment, sanitizer, or unclean food surfaces'),
  waste: t('厕所不合格，或垃圾没处理好', 'Toilet facilities or garbage handling'),
  unstated: t('不合格或关停，但县里没有列出违规', 'Failed or closed, but the county lists no violations'),
  other: t('归不进以上几类，点开看记录', 'None of the above. Open the place for details'),
})[type];

const MOST = 3;
/** 5 categories: cockroaches, food temperature, cleaning and disinfection */
export function eventNames(types: EventType[]): string {
  const names = types.slice(0, MOST).map(eventName).join(t('、', ', '));
  return types.length > MOST ? t(`${names}等 ${types.length} 类`, `${names} +${types.length - MOST}`) : names;
}

/** Group yellow and red inspections newest first. Fall back to the placard when the latest inspection
 * lacks types. */
export function eventOf(found: Pick<RecentEvent, 'date' | 'result' | 'types'>[], live = false): PlaceEvent | undefined {
  if (!found[0]?.types) return undefined;
  const visits = found.flatMap(({ date, result, types }) => (types ? [{ date, result, types: types.length ? types : ['other' as const] }] : []))
    .sort((a, b) => Number(a.result === 'pass') - Number(b.result === 'pass')); // Passed visits with light findings only go last
  return { types: [...new Set(visits.flatMap((v) => v.types))], visits, date: visits[0]!.date, live };
}

/** The color of the placard on the first few cards indicates the result of the most recent inspection
 * that found it. */
export const cardKinds = ({ types, visits }: PlaceEvent): Kind[] => types.slice(0, CARDS).map((x) => visits.find((v) => v.types.includes(x))?.result ?? 'unknown');

/** Show at most three cards */
export const CARDS = 3;
/** Fan cards around a pivot below their centers. Step is the angle in degrees and pivot is measured in
 * card heights. Keep over 60% visible when open. Match the selected resting angle and .event-cards in
 * styles.css. */
export const FAN = { shut: { step: 11, pivot: 0.8 }, open: { step: 24, pivot: 1.6 }, lean: 0.25, picked: 0.4 };
const between = (key: 'step' | 'pivot', open: number) => FAN.shut[key] + (FAN.open[key] - FAN.shut[key]) * open;
export const fanPivot = (open: number) => between('pivot', open);
/** Rotate the back panel (0 is front) by how many degrees. open ranges from 0 to 1 */
export const fanAngle = (back: number, n: number, open: number) => between('step', open) * (back - (n - 1) * FAN.lean);
/** The distance from the center (x, y) when the first card wasn't rotated falls on no card is -1.
 * Measured in card edge units. */
export function cardAt(x: number, y: number, n: number, open: number): number {
  const drop = fanPivot(open);
  for (let back = 0; back < n; back++) {
    const a = (fanAngle(back, n, open) * Math.PI) / 180;
    const [u, v] = [x * Math.cos(a) + (y - drop) * Math.sin(a), (y - drop) * Math.cos(a) - x * Math.sin(a) + drop];
    if (Math.abs(u) <= 0.5 && Math.abs(v) <= 0.5) return back;
  }
  return -1;
}

/** Detail card back: now shows most recent yellow/red placard after failure to pass; rest is
 * historical. Both groups sorted by severity. times = number of yellow/red inspections recorded. Each
 * entry or same-day record counts once. */
export function eventCloud({ types, visits }: PlaceEvent, passed: boolean, record: Pick<RecentEvent, 'date' | 'types'>[] = visits): { type: EventType; now: boolean; times: number }[] {
  const tags = EVENT_TYPES.filter((type) => types.includes(type)).map((type) => ({
    type,
    now: !passed && !!visits[0]?.types.includes(type),
    times: new Set(record.filter((v) => (v.types?.length === 0 ? type === 'other' : v.types?.includes(type))).map((v) => v.date)).size,
  }));
  return [...tags.filter((x) => x.now), ...tags.filter((x) => !x.now)];
}

export function eventCounts(places: Place[]): [EventType, number][] {
  const n = new Map<EventType, number>();
  for (const p of places) for (const x of p.event?.types ?? []) n.set(x, (n.get(x) ?? 0) + 1);
  return EVENT_TYPES.flatMap((x) => (n.has(x) ? [[x, n.get(x)!] as [EventType, number]] : []));
}

/** Icon, 24×24. 'fill' is solid, 'line' uses 2px lines. Shared between web and map. bug, droplet-off,
 * meat, temperature, license, tools-kitchen-2, wash-hand, mood-sick, hand-stop, faucet, soup, clock, flame, calendar-x,
 * fish, flask, carrot, egg-cracked, pipeline, trash and help from Tabler Icons (MIT); others are custom. */
export const EVENT_ICONS: Partial<Record<EventType, { fill?: string; line: string }>> = {
  sewage: { line: 'M3 4v7M3 5h9a5 5 0 0 1 5 5v1h-5v-1h-9M3 16.5c1.5 -1.3 3 -1.3 4.5 0s3 1.3 4.5 0s3 -1.3 4.5 0s3 1.3 4.5 0M3 20.5c1.5 -1.3 3 -1.3 4.5 0s3 1.3 4.5 0s3 -1.3 4.5 0s3 1.3 4.5 0' },
  roach: { fill: 'M12 6c2.8 0 4 3 4 7s-1.6 8.5 -4 8.5s-4 -4.5 -4 -8.5s1.2 -7 4 -7', line: 'M11.2 6c-.4 -2 -2.2 -3.5 -4.7 -3.5M12.8 6c.4 -2 2.2 -3.5 4.7 -3.5M8 10.5l-4 -2.5M8 13.8h-4.7M8.5 17l-3.8 3M16 10.5l4 -2.5M16 13.8h4.7M15.5 17l3.8 3' },
  // Front view of a head. Ears and eyes are holes: they run the other way round, so the background shows through
  rodent: { fill: 'M1.2 6.4a4.2 4.2 0 1 0 8.4 0a4.2 4.2 0 1 0 -8.4 0M14.4 6.4a4.2 4.2 0 1 0 8.4 0a4.2 4.2 0 1 0 -8.4 0M12 5.6c-4 0 -6.8 2.3 -6.8 5.7c0 3.7 4 10.2 6.8 10.2s6.8 -6.5 6.8 -10.2c0 -3.4 -2.8 -5.7 -6.8 -5.7M3.2 6a1.7 1.7 0 1 1 3.4 0a1.7 1.7 0 1 1 -3.4 0M17.4 6a1.7 1.7 0 1 1 3.4 0a1.7 1.7 0 1 1 -3.4 0M8.05 11.8a1.25 1.25 0 1 1 2.5 0a1.25 1.25 0 1 1 -2.5 0M13.45 11.8a1.25 1.25 0 1 1 2.5 0a1.25 1.25 0 1 1 -2.5 0', line: 'M5.4 16l-3.9 -.7M6.6 18.7l-3.4 1.5M18.6 16l3.9 -.7M17.4 18.7l3.4 1.5' },
  fly: { fill: 'M12 3.5a2.3 2.3 0 1 1 0 4.6a2.3 2.3 0 0 1 0 -4.6M12 9c1.7 0 2.5 2 2.5 5s-1 6.5 -2.5 6.5s-2.5 -3.5 -2.5 -6.5s.8 -5 2.5 -5', line: 'M9.8 9.5c-4 .5 -7.3 4 -6.8 9c3 .5 5.8 -1.5 6.7 -5M14.2 9.5c4 .5 7.3 4 6.8 9c-3 .5 -5.8 -1.5 -6.7 -5' },
  pest: { line: 'M9 9v-1a3 3 0 0 1 6 0v1M8 9h8a6 6 0 0 1 1 3v3a5 5 0 0 1 -10 0v-3a6 6 0 0 1 1 -3M3 13h4M17 13h4M12 20v-6M4 19l3.35 -2M20 19l-3.35 -2M4 7l3.75 2.4M20 7l-3.75 2.4' },
  water: { line: 'M18.963 14.938a6.54 6.54 0 0 0 -.899 -4.06l-4.89 -7.26c-.42 -.626 -1.287 -.804 -1.936 -.398a1.376 1.376 0 0 0 -.41 .397l-1.282 1.9m-1.625 2.415l-1.986 2.946c-1.695 2.837 -1.035 6.44 1.567 8.545c2.602 2.105 6.395 2.105 8.996 0a6.83 6.83 0 0 0 1.376 -1.499M3 3l18 18' },
  food: { line: 'M13.62 8.382l1.966 -1.967a2 2 0 1 1 3.414 -1.415a2 2 0 1 1 -1.413 3.414l-1.82 1.821M5.904 18.596c2.733 2.734 5.9 4 7.07 2.829c1.172 -1.172 -.094 -4.338 -2.828 -7.071c-2.733 -2.734 -5.9 -4 -7.07 -2.829c-1.172 1.172 .094 4.338 2.828 7.071M12.975 21.425c3.905 -3.906 4.855 -9.288 2.121 -12.021c-2.733 -2.734 -8.115 -1.784 -12.02 2.121' },
  temp: { line: 'M10 13.5a4 4 0 1 0 4 0v-8.5a2 2 0 0 0 -4 0v8.5M10 9h4' },
  permit: { line: 'M15 21h-9a3 3 0 0 1 -3 -3v-1h10v2a2 2 0 0 0 4 0v-14a2 2 0 1 1 2 2h-2m2 -4h-11a3 3 0 0 0 -3 3v11M9 7h4M9 11h4' },
  sanitize: { line: 'M19 3v12h-5c-.023 -3.681 .184 -7.406 5 -12m0 12v6h-1v-3m-10 -14v17m-3 -17v3a3 3 0 1 0 6 0v-3' },
  hands: { line: 'M3.486 8.965c.168 .02 .34 .033 .514 .035c.79 .009 1.539 -.178 2 -.5c.426 -.296 .777 -.5 1.5 -.5h1M16 8l.615 .034c.552 .067 1.046 .23 1.385 .466c.461 .322 1.21 .509 2 .5c.17 0 .339 -.014 .503 -.034M14 10.5l.586 .578a1.516 1.516 0 0 0 2 0c.476 -.433 .55 -1.112 .176 -1.622l-1.762 -2.456c-.37 -.506 -1.331 -1 -2 -1h-3.117a1 1 0 0 0 -.992 .876l-.499 3.986a3.857 3.857 0 0 0 2.608 4.138a2.28 2.28 0 0 0 3 -2.162v-2.338M3 6l1.721 10.329a2 2 0 0 0 1.973 1.671h10.612a2 2 0 0 0 1.973 -1.671l1.721 -10.329' },
  sick: { line: 'M12 21a9 9 0 1 1 0 -18a9 9 0 0 1 0 18M9 10h-.01M15 10h-.01M8 16l1 -1l1.5 1l1.5 -1l1.5 1l1.5 -1l1 1' },
  bare: { line: 'M8 13v-7.5a1.5 1.5 0 0 1 3 0v6.5M11 5.5v-2a1.5 1.5 0 1 1 3 0v8.5M14 5.5a1.5 1.5 0 0 1 3 0v6.5M17 7.5a1.5 1.5 0 0 1 3 0v8.5a6 6 0 0 1 -6 6h-2h.208a6 6 0 0 1 -5.012 -2.7a69.74 69.74 0 0 1 -.196 -.3c-.312 -.479 -1.407 -2.388 -3.286 -5.728a1.5 1.5 0 0 1 .536 -2.022a1.867 1.867 0 0 1 2.28 .28l1.47 1.47' },
  sink: { line: 'M4 9h11a5 5 0 0 1 5 5v2h-4v-2a1 1 0 0 0 -1 -1h-11M4 7v8M10 9v-4M7 5h6M18 20v.01' },
  cooling: { line: 'M8 13.5a4 4 0 1 0 4 0v-8.5a2 2 0 0 0 -4 0v8.5M18.5 4v9M15.5 10l3 3l3 -3' },
  hot: { line: 'M4 11h16a1 1 0 0 1 1 1v.5c0 1.5 -2.517 5.573 -4 6.5v1a1 1 0 0 1 -1 1h-8a1 1 0 0 1 -1 -1v-1c-1.687 -1.054 -4 -5 -4 -6.5v-.5a1 1 0 0 1 1 -1M12 4a2.4 2.4 0 0 0 -1 2a2.4 2.4 0 0 0 1 2M16 4a2.4 2.4 0 0 0 -1 2a2.4 2.4 0 0 0 1 2M8 4a2.4 2.4 0 0 0 -1 2a2.4 2.4 0 0 0 1 2' },
  room: { line: 'M3 12a9 9 0 1 0 18 0a9 9 0 0 0 -18 0M12 7v5l3 3' },
  cook: { line: 'M12 10.941c2.333 -3.308 .167 -7.823 -1 -8.941c0 3.395 -2.235 5.299 -3.667 6.706c-1.43 1.408 -2.333 3.294 -2.333 5.588c0 3.704 3.134 6.706 7 6.706c3.866 0 7 -3.002 7 -6.706c0 -1.712 -1.232 -4.403 -2.333 -5.588c-2.084 3.353 -3.257 3.353 -4.667 2.235' },
  cold: { line: 'M12 2.5v19M3.77 7.25l16.46 9.5M3.77 16.75l16.46 -9.5M9.4 3.7L12 6.3L14.6 3.7M17.89 5.6L16.94 9.15L20.49 10.1M20.49 13.9L16.94 14.85L17.89 18.4M14.6 20.3L12 17.7L9.4 20.3M6.11 18.4L7.06 14.85L3.51 13.9M3.51 10.1L7.06 9.15L6.11 5.6' },
  thermo: { line: 'M10 13.5a4 4 0 1 0 4 0v-8.5a2 2 0 0 0 -4 0v8.5M10 9h4' },
  cross: { line: 'M13.62 8.382l1.966 -1.967a2 2 0 1 1 3.414 -1.415a2 2 0 1 1 -1.413 3.414l-1.82 1.821M5.904 18.596c2.733 2.734 5.9 4 7.07 2.829c1.172 -1.172 -.094 -4.338 -2.828 -7.071c-2.733 -2.734 -5.9 -4 -7.07 -2.829c-1.172 1.172 .094 4.338 2.828 7.071M7.5 16l1 1M12.975 21.425c3.905 -3.906 4.855 -9.288 2.121 -12.021c-2.733 -2.734 -8.115 -1.784 -12.02 2.121' },
  spoiled: { line: 'M13 21h-7a2 2 0 0 1 -2 -2v-12a2 2 0 0 1 2 -2h12a2 2 0 0 1 2 2v6.5M16 3v4M8 3v4M4 11h16M22 22l-5 -5M17 22l5 -5' },
  source: { line: 'M16.69 7.44a6.973 6.973 0 0 0 -1.69 4.56c0 1.747 .64 3.345 1.699 4.571M2 9.504c7.715 8.647 14.75 10.265 20 2.498c-5.25 -7.761 -12.285 -6.142 -20 2.504M18 11v.01M11.5 10.5c-.667 1 -.667 2 0 3' },
  chemical: { line: 'M9 3l6 0M10 9l4 0M10 3v6l-4 11a.7 .7 0 0 0 .5 1h11a.7 .7 0 0 0 .5 -1l-4 -11v-6' },
  produce: { line: 'M3 21s9.834 -3.489 12.684 -6.34a4.487 4.487 0 0 0 0 -6.344a4.483 4.483 0 0 0 -6.342 0c-2.86 2.861 -6.347 12.689 -6.347 12.689l.005 -.005M9 13l-1.5 -1.5M16 14l-2 -2M22 8s-1.14 -2 -3 -2c-1.406 0 -3 2 -3 2s1.14 2 3 2s3 -2 3 -2M16 2s-2 1.14 -2 3s2 3 2 3s2 -1.577 2 -3c0 -1.86 -2 -3 -2 -3' },
  advisory: { line: 'M19 14.083c0 4.154 -2.966 6.74 -7 6.917c-4.2 0 -7 -2.763 -7 -6.917c0 -5.538 3.5 -11.09 7 -11.083c3.5 .007 7 5.545 7 11.083M12 3l-1.5 5l3.5 2.5l-2 3.5' },
  plumbing: { line: 'M3 4h8M4 4v5a6 6 0 0 0 6 6h3a1 1 0 0 1 1 1v4M10 4v4a1 1 0 0 0 1 1h3a6 6 0 0 1 6 6v5M13 20h8M12 9v6' },
  exposed: { line: 'M2.5 19h19M4.5 15.5a7.5 7.5 0 0 1 15 0zM12 8v-2.5' },
  dishes: { line: 'M19 3v12h-5c-.023 -3.681 .184 -7.406 5 -12m0 12v6h-1v-3m-10 -14v17m-3 -17v3a3 3 0 1 0 6 0v-3' },
  waste: { line: 'M4 7l16 0M10 11l0 6M14 11l0 6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2 -2l1 -12M9 7v-3a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v3' },
  unstated: { line: 'M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0M12 17l0 .01M12 13.5a1.5 1.5 0 0 1 1 -1.5a2.6 2.6 0 1 0 -3 -4' },
};
