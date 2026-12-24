import { IconChevronRight, IconRefresh, IconX } from '@tabler/icons-react';
import clsx from 'clsx';
import { Popover } from 'radix-ui';
import { formatDate, label, windowStart } from '../lib/places';
import type { County, RecentState } from '../lib/types';
import { IconButton, Mark, Out } from './ui';
import { t } from '../lib/lang';
import { serverText } from '../lib/server-text';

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
    data.later_checked === false && t('这次没查到后续检查，已通过的店可能没有标出来。', 'Later inspections could not be checked, so some places that have since passed may not be marked.'),
  ].filter(Boolean).join(t('', ' '));
  if (data.latest_inspection_date && data.latest_inspection_date < windowStart(days)) {
    const last = formatDate(data.latest_inspection_date);
    return { text: t('无数据', 'No data'), more: t(`公开数据停在 ${last}。这段时间没有数据，不等于没有问题。${more}`, `Public data stops at ${last}. No data for this period does not mean no problems. ${more}`), stopped: true };
  }
  return { text: '', more };
}

/** 列表上直接显示覆盖限制。来源日期与本站保存时间不能混用。 */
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

/** 选“不限”时说明各县实际能查到多早 */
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

const group = <span aria-hidden className="inline-flex size-7 items-center justify-center rounded-full border-2 border-green-card border-r-yellow-card text-xs font-bold">×8</span>;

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

export function DataNotes({ counties, states, days, latest }: { counties: County[]; states: CountyStates; days: number | null; latest: CountyStates }) {
  return (
    <Popover.Root>
      <Popover.Trigger className="flex min-h-9 w-full items-center gap-2 rounded-lg text-[13px] hover:bg-sunken">
        {group}{t('区域家数', 'Places')}
        <span className="ml-1 flex items-center gap-1.5"><Mark small kind="conditional_pass" badge="76" />{t('单店分数', 'Score')}</span>
        <span className="ml-auto flex items-center font-semibold">{t('图例与数据', 'Legend & data')}<IconChevronRight size={16} /></span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content collisionPadding={12} sideOffset={8} align="start" className="floating scroller z-50 max-h-[min(640px,var(--radix-popover-content-available-height))] w-[min(380px,calc(100vw-24px))] rounded-2xl p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold">{t('图例', 'Legend')}</h2>
            <Popover.Close asChild><IconButton label={t('关闭', 'Close')} className="-my-1 -mr-2"><IconX size={20} /></IconButton></Popover.Close>
          </div>
          <ul className="mt-2 space-y-3 text-sm">{legend().map(([mark, text]) => <li key={text} className="flex items-center gap-3"><span className="flex w-9 shrink-0 justify-center">{mark}</span>{text}</li>)}</ul>
          <h2 className="mt-6 text-base font-bold">{t('各县数据', 'Data by county')}</h2>
          <p className="mt-1 text-sm text-muted">{t('各县评分规则不同。本站保存时间按湾区时间显示，与官方检查日期分开列出。', 'Scoring differs by county. Snapshots use Pacific time and are separate from inspection dates.')}</p>
          {days === null && <div className="mt-3"><AllTimeNote counties={counties} states={states} /></div>}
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
                  {days === null && data?.saved_at && <p>{t('历史名单保存于', 'History snapshot')} {snapshotTime(data.saved_at)}</p>}
                  {more && <p>{more}</p>}
                  <p className="text-muted">{serverText(c.note)}</p>
                  <Out href={c.portal}>{t('官方查询页', 'Official search page')}</Out>
                </li>
              );
            })}
          </ul>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
