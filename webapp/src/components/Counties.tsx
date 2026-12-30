import * as region from '#region';
import { IconChevronRight, IconRefresh, IconX } from '@tabler/icons-react';
import clsx from 'clsx';
import { Popover } from 'radix-ui';
import { formatDate, label, windowStart } from '../lib/places';
import { eventHint, eventName, eventOf, EVENT_TYPES } from '../lib/events';
import type { County, EventType, Kind, RecentState } from '../lib/types';
import { EventIcon, IconButton, GroupMark, Mark, Out } from './ui';
import { t } from '../lib/lang';
import { serverText } from '../lib/server-text';
import { HOSTED } from '../lib/api';
import { pointsBadge, signName, SIGNS } from '../lib/ratings';
import { scoreNote } from './RatingCard';

/** 2026-12-03 -> 12/2026 */
export const monthYear = (date: string) => date.replace(/^(\d{4})-(\d\d).*/, '$2/$1');

const snapshotTime = (seconds: number) => new Date(seconds * 1000).toLocaleString(t('zh-CN', 'en-US'), {
  timeZone: 'America/Los_Angeles', dateStyle: 'medium', timeStyle: 'short',
});

export type CountyStates = Record<string, RecentState>;

export function countyStatus(state: RecentState | undefined, days: number | null): { text: string; more: string; stopped?: boolean; busy?: boolean } {
  if (!state || state.phase === 'loading') return { text: t('查询中', 'Loading'), more: '', busy: true };
  if (state.phase === 'error' && state.outdated) return { text: t('要重启', 'Restart'), more: t('电脑上的 server.py 还是旧版，不支持不限时间。请重启它，再刷新页面。', 'server.py on the computer is an old version without all-time history. Restart it, then reload this page.') };
  if (state.phase === 'error') return { text: t('没连上', 'Failed'), more: t('官方来源这次没有返回数据，列表里缺这个县。', 'The official source returned no data this time, so this county is missing from the list.') };
  const { data } = state;
  const more = [
    data.refresh_failed && t('刷新失败，数据可能过期。', 'Refresh failed. Data may be out of date.'),
    state.refreshing && t('正在更新。', 'Refreshing.'),
    data.truncated && t('数量太多，没有列全。', 'Too many results, so the list is not complete.'),
    data.types_checked === false && t('这次没查到违规明细，事件视图里认不出问题类型。', 'Violation details could not be checked, so problem types are missing in the events view.'),
    data.later_checked === false && t('这次没查到后续检查，已通过的店可能没有标出来。', 'Later inspections could not be checked, so some places that have since passed may not be marked.'),
  ].filter(Boolean).join(t('', ' '));
  if (data.latest_inspection_date && data.latest_inspection_date < windowStart(days)) {
    const last = formatDate(data.latest_inspection_date);
    return { text: t('无数据', 'No data'), more: t(`公开数据停在 ${last}。这段时间没有数据，不等于没有问题。${more}`, `Public data stops at ${last}. No data for this period does not mean no problems. ${more}`), stopped: true };
  }
  return { text: '', more };
}

/** Show coverage limits directly on the list. Do not mix source dates with dates stored on this site. */
export function Coverage({ counties, states, value, days }: Pick<ChipsProps, 'counties' | 'states' | 'value' | 'days'>) {
  const notes: string[] = [];
  const since = windowStart(days);
  const delayed = windowStart(7);
  let lateStart = '';
  for (const c of counties) {
    if (!c.recent || (value && c.id !== value)) continue;
    const name = c.name.replace(/ County$/, '');
    const state = states[c.id];
    if (state?.phase === 'error') notes.push(name + t(' 加载失败', ' unavailable'));
    if (state?.phase !== 'ready') continue;
    const { latest_inspection_date: last, truncated, refresh_failed } = state.data;
    if (last && last < delayed) notes.push(name + t(` 截至 ${formatDate(last)}`, ` through ${formatDate(last)}`));
    if (since && state.data.since > since && state.data.since > lateStart) lateStart = state.data.since;
    if (c.id === 'san_mateo') notes.push(name + t(' 仅最新牌色', ' latest only'));
    if (refresh_failed || truncated) notes.push(name + (refresh_failed ? t(' 刷新失败', ' refresh failed') : t(' 名单不全', ' incomplete')));
  }
  if (lateStart) notes.push(t(`部分数据从 ${formatDate(lateStart)} 起`, `Some data starts ${formatDate(lateStart)}`));
  return notes.length ? <p className="text-[13px] leading-5 text-muted">{notes.join(' · ')}</p> : null;
}

interface ChipsProps {
  counties: County[];
  states: CountyStates;
  counts: Record<string, number>;
  days: number | null;
  value: string | null;
  onChange(id: string | null): void;
  onRetry(id: string): void;
}

export function CountyChips({ counties, states, counts, days, value, onChange, onRetry }: ChipsProps) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label={t('按县筛选', 'Filter by county')}>
      {counties.filter((c) => c.recent).map((c) => {
        const failed = states[c.id]?.phase === 'error';
        const { text, stopped, busy } = countyStatus(states[c.id], days);
        const on = value === c.id;
        return (
          <div key={c.id} className="inline-flex items-center">
            <button
              type="button"
              aria-pressed={on}
              onClick={() => onChange(on ? null : c.id)}
              className={clsx('inline-flex min-h-9 shrink-0 items-center gap-2 rounded-full border px-3 text-[13px] whitespace-nowrap transition-colors', on ? 'border-ink bg-ink text-surface' : 'border-line hover:border-muted', stopped && !on && 'border-dashed text-muted')}
            >
              {c.name.replace(/ County$/, '')}
              <span className={clsx('font-semibold', failed && !on && 'text-alarm', busy && 'font-normal')}>{text || (counts[c.id] ?? 0)}</span>
            </button>
            {failed && <IconButton label={t(`重试 ${c.name}`, `Retry ${c.name}`)} onClick={() => onRetry(c.id)}><IconRefresh size={16} /></IconButton>}
          </div>
        );
      })}
    </div>
  );
}

/** Select 'No Limit' to show how early inspections are actually available for each county. */
export function AllTimeNote({ counties, states }: { counties: County[]; states: CountyStates }) {
  return (
    <div className="text-[13px] text-muted">
      <p>{t('各县公开数据里能查到的全部黄/红牌：', 'All yellow and red results in each county’s public data:')}</p>
      <ul className="mt-1">
        {counties.filter((c) => c.recent).map((c) => {
          const s = states[c.id];
          const first = s?.phase === 'ready' ? s.data.items.flatMap((i) => i.events).reduce((a, e) => (e.date && e.date < a ? e.date : a), '9') : '';
          const end = s?.phase === 'ready' ? s.data.latest_inspection_date : null;
          const text = s?.phase === 'error' ? (s.outdated ? t('要重启 server.py', 'Restart server.py') : t('没连上', 'Failed')) : !first ? t('查询中', 'Loading') : first === '9' ? t('没有记录', 'No records') : c.id === 'san_mateo' ? t('只有最新结果仍是黄/红牌的', 'Only if still yellow/red') : end && end < windowStart(30) ? t(`${monthYear(first)} 起，停在 ${monthYear(end)}`, `${monthYear(first)} to ${monthYear(end)}`) : t(`${monthYear(first)} 起`, `Since ${monthYear(first)}`);
          return <li key={c.id} className="flex justify-between"><span>{c.name.replace(/ County$/, '')}</span><span>{text}</span></li>;
        })}
      </ul>
    </div>
  );
}

const group = <span aria-hidden className={clsx('inline-flex size-7 items-center justify-center rounded-full border-2 text-xs font-bold', region.rated ? 'border-excellent-card border-r-okay-card border-b-good-card' : 'border-green-card border-r-yellow-card')}>×8</span>;

const sample = (result: Kind, types: EventType[], live = false) => eventOf([{ date: null, result, types }], live);
/** Legend for event view: color is placard color, symbol is violation type */
const eventLegend = () => [
  [group, t('×8 表示区域内有 8 家店。外圈按家数分色，后续通过的计入绿色。', '×8 groups eight places. The ring shows their results by count, including later passes in green.')],
  [<Mark key="a" small kind="closure" event={sample('closure', ['roach'])} />, label('closure')],
  [<Mark key="b" small kind="conditional_pass" event={sample('conditional_pass', ['temp'])} />, label('conditional_pass')],
  [<Mark key="c" small kind="closure" event={sample('closure', ['roach', 'temp', 'hands'])} />, t('几张卡片：查到几类问题。最近一次里最严重的放在最前，点开看全部', 'Several cards: several problems. The most serious one from the latest visit is in front. Open it to see all')],
  [<Mark key="d" small kind="closure" event={sample('closure', ['roach'], true)} />, t('红光：近 90 天查到，公开记录里还没看到后续通过', 'Red glow: found in the last 90 days, no later pass seen in the public record')],
  [<Mark key="e" small kind="closure" done event={sample('closure', ['roach'])} />, t('半透明、虚线边：历史事件，之后的检查已通过', 'See-through with a dashed edge: in the past, passed a later inspection')],
  [<Mark key="f" small kind="pass" />, t('没有查到黄/红牌的店', 'No yellow or red result found')],
] as const;

const legend = () => [
  [group, t('×8 表示区域内有 8 家店。外圈按家数分色，后续通过的计入绿色。', '×8 groups eight places. The ring shows their results by count, including later passes in green.')],
  [<Mark key="a" small kind="closure" />, label('closure')],
  [<Mark key="b" small kind="conditional_pass" />, label('conditional_pass')],
  [<Mark key="c" small kind="pass" />, label('pass')],
  [<Mark key="d" small kind="unknown" />, t('没有结果', 'No result')],
  [<Mark key="e" small kind="closure" done />, t('淡色绿圈：之后的检查已通过', 'Faded with green ring: passed a later inspection')],
  [<Mark key="f" small kind="pass" past />, t('黄圈：现在通过，近几次有过黄/红牌', 'Yellow ring: passing now, recently yellow or red')],
  [<Mark key="g" small kind="pass" badge="92" />, t('数字：Santa Clara 官方分数', 'Number: official Santa Clara score')],
  [<Mark key="h" small kind="pass" badge="≈86" guess />, t('≈ 虚线：估算分，非官方，只供粗略比较', '≈ dashed: unofficial estimate, for rough comparison only')],
] as const;

/** Rated regions, score view */
const ratedLegend = (raw: boolean) => [
  [group, t('×8 表示这里有 8 家店，外圈按家数分色。放大后还在的，是同一个地址的几家店，点开选。放大以后右上角有红点：里面有店近 90 天内检查不合格。', '×8 groups eight places, and the ring shows their ratings by count. If it stays when you zoom in, the places share one address: click to choose. Once zoomed in, a red dot means one of them failed its latest inspection within 90 days.')],
  ...SIGNS.map((sign) => [<Mark key={sign} small kind={sign} badge={pointsBadge({ excellent: 0, good: 10, okay: 25, improve: 45, none: 5 }[sign], raw)} />, sign === 'none' ? t('没有评级：新店、超市、学校等', 'Not rated: new places, grocery stores, schools and others') : t(`门口评级：${signName(sign)}`, `Rating at the door: ${signName(sign)}`)] as const),
  [<GroupMark key="place" look="market" tones={['excellent', 'excellent', 'good', 'none']} />, t('购物车、楼房等图案：同一家超市、公司或场馆的几个许可证收在一起，外圈是各部门评级的比例。县里没有给整家店的评级或分数，点开看每个部门', 'A cart, a building and so on: several permits of one supermarket, company or venue in one place. The ring shows the share of each rating. The county gives no rating or score for the whole place, so open it to see each part')],
  [<Mark key="alert" small kind="good" badge={pointsBadge(35, raw)} alert />, t('红圈：近 90 天内的最近一次检查不合格，之后还没有合格记录。复查合格后红圈消失', 'Red ring: failed the latest inspection within the last 90 days, no pass on record since. It goes away after a pass')],
  [<Mark key="closed" small kind="closure" />, t('检查后关停，之后还没有合格记录', 'Closed by an inspection, no pass on record since')],
] as const;

const ratedEventLegend = () => [
  [group, t('×8 表示这里有 8 家店，外圈按检查结果分色，之后合格的计入绿色。', '×8 groups eight places. The ring shows their results by count, with later passes in green.')],
  [<Mark key="a" small kind="closure" event={sample('closure', ['sewage'])} />, t('检查后关停', 'Closed by the inspection')],
  [<Mark key="b" small kind="unsatisfactory" event={sample('unsatisfactory', ['hands'])} />, t('不合格：查到至少一项高风险违规（县里称为 RED）', 'Unsatisfactory: at least one high-risk violation, which the county calls RED')],
  [<Mark key="c" small kind="noted" event={sample('noted', ['pest'])} />, t('检查合格，但查到虫鼠、防护、污水或高风险问题', 'Passed, but with pests, unprotected entry points, sewage or a high-risk violation noted')],
  [<Mark key="g" small kind="pass" event={sample('pass', ['dishes'])} />, t('检查合格，只有较轻的问题。默认不显示，在筛选里选了才有', 'Passed with minor problems only. Hidden until you pick one in the filters')],
  [<Mark key="d" small kind="unsatisfactory" event={sample('unsatisfactory', ['hands', 'cold', 'cross'])} />, t('几张卡片：查到几类问题。最严重的放在最前，点开看全部', 'Several cards: several problems, the most serious one in front. Open it to see all')],
  [<Mark key="e" small kind="unsatisfactory" event={sample('unsatisfactory', ['cooling'], true)} />, t('红光：近 90 天查到，之后还没有合格记录', 'Red glow: found in the last 90 days, no pass on record since')],
  [<Mark key="f" small kind="unsatisfactory" done event={sample('unsatisfactory', ['cold'])} />, t('半透明、虚线边：历史事件。之后已合格，或者已过 90 天', 'See-through with a dashed edge: in the past. It passed later, or over 90 days have gone by')],
] as const;

/** What are the official county websites? Not every county offers individual restaurant lookup. */
const portalName = (county: string) => (county === 'marin' ? t('官方数据页', 'Official data page') : county === 'alameda' ? t('官方说明页', 'Official information page') : t('官方查询页', 'Official search page'));

/** Data sources and what's sent to whom. README's 'what leaves this computer' is the full version;
 * change behavior in two places together. */
function Sources({ suggest }: { suggest: boolean }) {
  const via = HOSTED ? t('经本站服务器', 'through this site’s server') : t('经本机服务', 'through the server on your computer');
  return (
    <>
      <h2 className="mt-6 text-base font-bold">{t('数据来源与隐私', 'Sources and privacy')}</h2>
      <ul className="mt-2 list-disc space-y-2 pl-4 text-[13px]">
        <li>{t('检查记录来自各县的公开数据，只反映检查当时的情况，不代表现在的状况。', 'Inspections come from each county’s public data. They describe that visit only, not conditions today.')}</li>
        <li>{region.rated ? t('分数、问题类型和违规标题的中文由本站整理，不是官方说法。', 'Scores and problem types are this site’s own work, not official.') : t('估算分、问题类型和违规标题的中文由本站整理，不是官方说法。', 'Estimated scores and problem types are this site’s own work, not official.')}</li>
        {region.rated && <li>{t('县里只公开地址，没有坐标。店的位置按地址从 Overture Maps 和美国人口普查局的数据里查到，可能差几十米。', 'The county publishes addresses without coordinates. Positions are looked up by address in data from Overture Maps and the US Census Bureau and can be off by some tens of meters.')}</li>}
        {region.rated && <li>{t('店铺类型由本站判断：先看县里登记的类别，再看店名和美国农业部的 SNAP（食品券）商店名单。公司食堂主要靠店名认，会有漏的和认错的。', 'The type of place is this site’s own work, based on the county’s class, the name, and the US Department of Agriculture’s list of stores that accept SNAP. Company cafeterias are mostly told by name, so some are missed or wrong.')}</li>}
        <li>{t('底图来自 ', 'The base map is from ')}<Out href="https://openfreemap.org">OpenFreeMap</Out>{t('，数据 © OpenStreetMap 贡献者。搜索里的部分店名和地址来自 ', ', data © OpenStreetMap contributors. Some names and addresses in search are from ')}<Out href="https://docs.overturemaps.org/attribution/">Overture Maps</Out>{t('。', '.')}</li>
        <li>{t('看地图时，OpenFreeMap 会知道你在看哪一带。', 'While you use the map, OpenFreeMap can tell which area you are viewing.')}</li>
        <li>{t(`搜索时，店名提示在浏览器里比对。按回车查询后，店名或地址会${via}发给县网站或美国人口普查局。${suggest ? '输入地址时，也会发给 Esri 找地址提示。' : ''}`, `Name suggestions are matched in your browser. When you press Enter, the name or address goes ${via} to county websites or the US Census Bureau.${suggest ? ' Addresses are also sent to Esri as you type, for suggestions.' : ''}`)}</li>
        <li>{t('在“我去过的”里导入的文件只在浏览器里解析，不上传，也不保存。你选了哪些店只记在这个浏览器里。查它们的检查时，会把店名和地址发给县网站，不含到访时间。', 'Files imported in My visits are read only in your browser. They are not uploaded or saved. The places you pick are remembered only in this browser. Checking their inspections sends names and addresses to county websites, without visit times.')}</li>
        <li>{t('只有你选择用 Google 查店名时，才会把地点编号发给 Google。', 'Place IDs go to Google only if you choose to look up names with Google.')}</li>
        {HOSTED && <li>{t('本站用 Vercel 统计访问量：打开了哪个页面、从哪个网站来、大概在哪个城市、用什么设备和浏览器。不用 cookie，统计里没有你看了哪家店、搜了什么。', 'This site counts visits with Vercel: the page opened, the site you came from, your approximate city, and your device and browser. It uses no cookies, and the statistics do not include which places you viewed or what you searched for.')}</li>}
      </ul>
    </>
  );
}

export function DataNotes({ counties, states, days, latest, events, raw, suggest }: { counties: County[]; states: CountyStates; days: number | null; latest: CountyStates; events: boolean; /** Penalty points instead of scores */ raw: boolean; suggest: boolean }) {
  return (
    <Popover.Root>
      <Popover.Trigger className="flex min-h-9 w-full items-center gap-2 rounded-lg text-[13px] hover:bg-sunken">
        {group}{t('区域家数', 'Places')}
        <span className="ml-1 flex items-center gap-1.5">{events ? <><Mark small kind={region.rated ? 'unsatisfactory' : 'conditional_pass'} event={sample(region.rated ? 'unsatisfactory' : 'conditional_pass', [region.rated ? 'cold' : 'temp'])} />{t('问题类型', 'Problem')}</> : <><Mark small kind={region.rated ? 'good' : 'conditional_pass'} badge={region.rated ? pointsBadge(10, raw) : '76'} />{region.rated && raw ? t('单店扣分', 'Penalty points') : t('单店分数', 'Score')}</>}</span>
        <span className="ml-auto flex items-center font-semibold">{t('图例与数据', 'Legend & data')}<IconChevronRight size={16} /></span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content collisionPadding={12} sideOffset={8} align="start" className="floating scroller fade-end z-50 max-h-[min(640px,var(--radix-popover-content-available-height))] w-[min(380px,calc(100vw-24px))] rounded-2xl p-4 pb-0">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold">{t('图例', 'Legend')}</h2>
            <Popover.Close asChild><IconButton label={t('关闭', 'Close')} className="-my-1 -mr-2"><IconX size={20} /></IconButton></Popover.Close>
          </div>
          <ul className="mt-2 space-y-3 text-sm">{(region.rated ? events ? ratedEventLegend() : ratedLegend(raw) : events ? eventLegend() : legend()).map(([mark, text]) => <li key={text} className="flex items-center gap-3"><span className="flex w-9 shrink-0 justify-center">{mark}</span>{text}</li>)}</ul>
          {region.rated && !events && <p className="mt-3 text-[13px] text-muted">{t('颜色和数字不是一回事：颜色是门口的评级，由县里按最近几次例行检查平均；数字只看最近一次例行检查。', 'Color and number are two things: the color is the rating at the door, averaged by the county over the last few routine inspections. The number is the latest routine inspection only. ')}{raw ? t('显示的是县里扣的分，越少越好，0 表示没有扣分。', 'It shows the county’s penalty points: fewer is better, and 0 means none were taken.') : scoreNote()}</p>}
          {events && (
            <>
              <h2 className="mt-6 text-base font-bold">{t('问题类型', 'Problem types')}</h2>
              <ul className="mt-2 space-y-2 text-sm">{EVENT_TYPES.map((x) => <li key={x} className="flex items-center gap-3"><span className="flex w-9 shrink-0 justify-center">{x === 'other' ? <Mark small kind="unknown" /> : <EventIcon type={x} size={20} />}</span><span><b className="font-semibold">{eventName(x)}</b><span className="block text-[13px] text-muted">{eventHint(x)}</span></span></li>)}</ul>
              <p className="mt-3 text-[13px] text-muted">{region.rated ? t('类型由本站按县里的违规项目归类，不是官方说法。先后参考县里每项扣的分，也是本站定的。水管、存放防护、洗碗消毒、厕所和垃圾、证照文书这五类默认不显示，在筛选里选了就能看到。扣分更少的项目没有归类，只写在店的检查记录里。', 'This site sorts the county’s violation items into these types. They are not official terms. The order loosely follows the points the county takes for each item and is also this site’s own. Plumbing, unprotected food, dishwashing, toilets and garbage, and paperwork are hidden until you pick them in the filters. Smaller items have no type and appear only in the place’s records.') : t('类型由本站按官方违规项目和检查员的文字归类，不是官方说法。严重程度按上面的先后排，也是本站定的。官方标出严重违规的只算严重的；San Francisco 和 Alameda 不标，所以列出的都算。', 'This site sorts official violation items and inspectors’ words into these types. They are not official terms. This list runs from most to least serious, which is also this site’s own ranking. Where the county marks major violations, only those count. San Francisco and Alameda do not, so all listed ones count.')}</p>
              <p className="mt-2 text-[13px] text-muted">{t('“未见后续通过”只表示公开数据里没有之后的通过记录，问题可能已经解决。', '“No later pass” only means the public data shows no pass since then. The problem may already be fixed.')}</p>
            </>
          )}
          <h2 className="mt-6 text-base font-bold">{t('各县数据', 'Data by county')}</h2>
          <p className="mt-1 text-sm text-muted">{t(`各县评分规则不同。本站保存时间按${region.name()}时间显示，与官方检查日期分开列出。`, 'Scoring differs by county. Snapshots use Pacific time and are separate from inspection dates.')}</p>
          {days === null && !region.rated && <div className="mt-3"><AllTimeNote counties={counties} states={states} /></div>}
          <ul className="mt-1 divide-y divide-line text-[13px]">
            {counties.map((c) => {
              const { more } = c.recent ? countyStatus(states[c.id], days) : { more: t('只能单店查，所以不在近期列表里。', 'Single lookups only, so it is not in the recent list.') };
              const s = states[c.id];
              const r = latest[c.id];
              const data = s?.phase === 'ready' ? s.data : null;
              const recent = r?.phase === 'ready' ? r.data : null;
              const last = recent?.latest_inspection_date ?? data?.latest_inspection_date;
              return (
                <li key={c.id} className="space-y-1 py-3">
                  <h3 className="text-sm font-semibold">{c.name}</h3>
                  {last && <p>{t('官方最新检查日期', 'Latest official inspection')} · {formatDate(last)}</p>}
                  {recent?.saved_at && <p>{t('近期名单保存于', 'Recent snapshot')} {snapshotTime(recent.saved_at)}</p>}
                  {days === null && !region.rated && data?.saved_at && <p>{t('历史名单保存于', 'History snapshot')} {snapshotTime(data.saved_at)}</p>}
                  {more && <p>{more}</p>}
                  <p className="text-muted">{serverText(c.note)}</p>
                  <Out href={c.portal}>{portalName(c.id)}</Out>
                </li>
              );
            })}
          </ul>
          <Sources suggest={suggest} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
