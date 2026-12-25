import { t } from './lang';
import type { EventType, Kind, Place, PlaceEvent, RecentEvent } from './types';

/** 先后和 server/events.py 里的 ORDER 一样 */
export const EVENT_TYPES: EventType[] = ['sewage', 'roach', 'rodent', 'pest', 'fly', 'water', 'food', 'temp', 'permit', 'sanitize', 'hands', 'other'];

/** 筛选里怎么分组，每一类只在一组里 */
export const EVENT_GROUPS = (): [string, EventType[]][] => [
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
  pest: t('虫鼠', 'Pests'),
  fly: t('飞虫', 'Flies'),
  water: t('供水或热水', 'Water supply'),
  food: t('食物不安全', 'Unsafe food'),
  temp: t('食物温度', 'Food temperature'),
  permit: t('证照或欠费', 'Permit or fees'),
  sanitize: t('清洁消毒', 'Sanitizing'),
  hands: t('洗手卫生', 'Hand hygiene'),
  other: t('其他', 'Other'),
})[type];

/** 官方检查表上对应的项目，写在图例里 */
export const eventHint = (type: EventType) => ({
  sewage: t('污水倒灌或排不掉', 'Wastewater backing up or not draining'),
  roach: t('检查员写明见到蟑螂，死的也算', 'Seen by the inspector, dead ones included'),
  rodent: t('见到老鼠或鼠粪', 'Rodents or their droppings seen'),
  pest: t('官方没写明是哪一种', 'The record does not say which kind'),
  fly: t('苍蝇、果蝇等', 'House flies, gnats and similar'),
  water: t('停水、没有热水或水温不够', 'No water, no hot water or not hot enough'),
  food: t('变质、受污染或来源不明', 'Spoiled, contaminated or from an unapproved source'),
  temp: t('冷藏、保温、冷却或加热不合格', 'Cold or hot holding, cooling or cooking'),
  permit: t('没有许可证或没缴费，和卫生无关', 'No permit or unpaid fees, not a hygiene finding'),
  sanitize: t('餐具、砧板等接触食物的表面', 'Utensils, boards and other food surfaces'),
  hands: t('洗手、手套、洗手池', 'Handwashing, gloves and hand sinks'),
  other: t('归不进以上几类，点开看记录', 'None of the above. Open the place for details'),
})[type];

const MOST = 3;
/** “蟑螂、食物温度、清洁消毒等 5 类” */
export function eventNames(types: EventType[]): string {
  const names = types.slice(0, MOST).map(eventName).join(t('、', ', '));
  return types.length > MOST ? t(`${names}等 ${types.length} 类`, `${names} +${types.length - MOST}`) : names;
}

/** 几次黄/红牌检查（从新到旧）合成一组卡片。最近一次没查到类型时为 undefined，照旧画牌色 */
export function eventOf(found: Pick<RecentEvent, 'date' | 'result' | 'types'>[], live = false): PlaceEvent | undefined {
  if (!found[0]?.types) return undefined;
  const visits = found.flatMap(({ date, result, types }) => (types ? [{ date, result, types: types.length ? types : ['other' as const] }] : []));
  return { types: [...new Set(visits.flatMap((v) => v.types))], visits, date: visits[0]!.date, live };
}

/** 最前面几张卡片的牌色：各是最近一次查到它的那次检查的结果 */
export const cardKinds = ({ types, visits }: PlaceEvent): Kind[] => types.slice(0, CARDS).map((x) => visits.find((v) => v.types.includes(x))?.result ?? 'unknown');

/** 最多画三张卡片 */
export const CARDS = 3;
/** 卡片像手里的牌一样绕下方一点转开。step 是相邻两张差几度，pivot 是那一点离卡片中心多远（几张卡片高）。
 *  open 时每张露出六成以上；picked 是选中而鼠标没停在上面时展开到哪。styles.css 里的 .event-cards 用同样的数 */
export const FAN = { shut: { step: 11, pivot: 0.8 }, open: { step: 24, pivot: 1.6 }, lean: 0.25, picked: 0.4 };
const between = (key: 'step' | 'pivot', open: number) => FAN.shut[key] + (FAN.open[key] - FAN.shut[key]) * open;
export const fanPivot = (open: number) => between('pivot', open);
/** 第 back 张（0 是最前面）转多少度。open 从 0 到 1 */
export const fanAngle = (back: number, n: number, open: number) => between('step', open) * (back - (n - 1) * FAN.lean);
/** 离最前面那张没转时的中心 (x, y) 的一点落在第几张上，都没落上是 -1。以卡片边长为单位 */
export function cardAt(x: number, y: number, n: number, open: number): number {
  const drop = fanPivot(open);
  for (let back = 0; back < n; back++) {
    const a = (fanAngle(back, n, open) * Math.PI) / 180;
    const [u, v] = [x * Math.cos(a) + (y - drop) * Math.sin(a), (y - drop) * Math.cos(a) - x * Math.sin(a) + drop];
    if (Math.abs(u) <= 0.5 && Math.abs(v) <= 0.5) return back;
  }
  return -1;
}

/** 明细大卡片反面的一片词。now 是最近一次黄/红牌查到、之后还没看到通过的；其余是历史。两组各按严重程度排 */
export function eventCloud({ types, visits }: PlaceEvent, passed: boolean): { type: EventType; now: boolean }[] {
  const tags = EVENT_TYPES.filter((type) => types.includes(type)).map((type) => ({ type, now: !passed && !!visits[0]?.types.includes(type) }));
  return [...tags.filter((x) => x.now), ...tags.filter((x) => !x.now)];
}

export function eventCounts(places: Place[]): [EventType, number][] {
  const n = new Map<EventType, number>();
  for (const p of places) for (const x of p.event?.types ?? []) n.set(x, (n.get(x) ?? 0) + 1);
  return EVENT_TYPES.flatMap((x) => (n.has(x) ? [[x, n.get(x)!] as [EventType, number]] : []));
}

/** 图标，24×24。fill 是实心的部分，line 用 2 px 的线画。网页和地图共用。
 *  bug、droplet-off、meat、temperature、license、tools-kitchen-2、wash-hand 来自 Tabler Icons（MIT），其余是自己画的 */
export const EVENT_ICONS: Partial<Record<EventType, { fill?: string; line: string }>> = {
  sewage: { line: 'M3 4v7M3 5h9a5 5 0 0 1 5 5v1h-5v-1h-9M3 16.5c1.5 -1.3 3 -1.3 4.5 0s3 1.3 4.5 0s3 -1.3 4.5 0s3 1.3 4.5 0M3 20.5c1.5 -1.3 3 -1.3 4.5 0s3 1.3 4.5 0s3 -1.3 4.5 0s3 1.3 4.5 0' },
  roach: { fill: 'M12 6c2.8 0 4 3 4 7s-1.6 8.5 -4 8.5s-4 -4.5 -4 -8.5s1.2 -7 4 -7', line: 'M11.2 6c-.4 -2 -2.2 -3.5 -4.7 -3.5M12.8 6c.4 -2 2.2 -3.5 4.7 -3.5M8 10.5l-4 -2.5M8 13.8h-4.7M8.5 17l-3.8 3M16 10.5l4 -2.5M16 13.8h4.7M15.5 17l3.8 3' },
  rodent: { fill: 'M2.5 15.5c.5 -2 2.7 -4.7 5.5 -5.8c0 -2 1.2 -3.2 2.7 -3s2.3 1.5 2 3c4 -.4 7.3 2.3 7.3 6.3v1.5h-15.5c-1.2 0 -2.2 -.8 -2 -2', line: 'M19 17.5c2.5 0 3.5 1 2.5 2.2s-4 1 -7.5 1' },
  fly: { fill: 'M12 3.5a2.3 2.3 0 1 1 0 4.6a2.3 2.3 0 0 1 0 -4.6M12 9c1.7 0 2.5 2 2.5 5s-1 6.5 -2.5 6.5s-2.5 -3.5 -2.5 -6.5s.8 -5 2.5 -5', line: 'M9.8 9.5c-4 .5 -7.3 4 -6.8 9c3 .5 5.8 -1.5 6.7 -5M14.2 9.5c4 .5 7.3 4 6.8 9c-3 .5 -5.8 -1.5 -6.7 -5' },
  pest: { line: 'M9 9v-1a3 3 0 0 1 6 0v1M8 9h8a6 6 0 0 1 1 3v3a5 5 0 0 1 -10 0v-3a6 6 0 0 1 1 -3M3 13h4M17 13h4M12 20v-6M4 19l3.35 -2M20 19l-3.35 -2M4 7l3.75 2.4M20 7l-3.75 2.4' },
  water: { line: 'M18.963 14.938a6.54 6.54 0 0 0 -.899 -4.06l-4.89 -7.26c-.42 -.626 -1.287 -.804 -1.936 -.398a1.376 1.376 0 0 0 -.41 .397l-1.282 1.9m-1.625 2.415l-1.986 2.946c-1.695 2.837 -1.035 6.44 1.567 8.545c2.602 2.105 6.395 2.105 8.996 0a6.83 6.83 0 0 0 1.376 -1.499M3 3l18 18' },
  food: { line: 'M13.62 8.382l1.966 -1.967a2 2 0 1 1 3.414 -1.415a2 2 0 1 1 -1.413 3.414l-1.82 1.821M5.904 18.596c2.733 2.734 5.9 4 7.07 2.829c1.172 -1.172 -.094 -4.338 -2.828 -7.071c-2.733 -2.734 -5.9 -4 -7.07 -2.829c-1.172 1.172 .094 4.338 2.828 7.071M12.975 21.425c3.905 -3.906 4.855 -9.288 2.121 -12.021c-2.733 -2.734 -8.115 -1.784 -12.02 2.121' },
  temp: { line: 'M10 13.5a4 4 0 1 0 4 0v-8.5a2 2 0 0 0 -4 0v8.5M10 9h4' },
  permit: { line: 'M15 21h-9a3 3 0 0 1 -3 -3v-1h10v2a2 2 0 0 0 4 0v-14a2 2 0 1 1 2 2h-2m2 -4h-11a3 3 0 0 0 -3 3v11M9 7h4M9 11h4' },
  sanitize: { line: 'M19 3v12h-5c-.023 -3.681 .184 -7.406 5 -12m0 12v6h-1v-3m-10 -14v17m-3 -17v3a3 3 0 1 0 6 0v-3' },
  hands: { line: 'M3.486 8.965c.168 .02 .34 .033 .514 .035c.79 .009 1.539 -.178 2 -.5c.426 -.296 .777 -.5 1.5 -.5h1M16 8l.615 .034c.552 .067 1.046 .23 1.385 .466c.461 .322 1.21 .509 2 .5c.17 0 .339 -.014 .503 -.034M14 10.5l.586 .578a1.516 1.516 0 0 0 2 0c.476 -.433 .55 -1.112 .176 -1.622l-1.762 -2.456c-.37 -.506 -1.331 -1 -2 -1h-3.117a1 1 0 0 0 -.992 .876l-.499 3.986a3.857 3.857 0 0 0 2.608 4.138a2.28 2.28 0 0 0 3 -2.162v-2.338M3 6l1.721 10.329a2 2 0 0 0 1.973 1.671h10.612a2 2 0 0 0 1.973 -1.671l1.721 -10.329' },
};
