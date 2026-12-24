import { IconInfoCircle, IconRefresh, IconX } from '@tabler/icons-react';
import clsx from 'clsx';
import { Popover } from 'radix-ui';
import { formatDate, label, windowStart } from '../lib/places';
import type { County, RecentState } from '../lib/types';
import { Count, IconButton, Mark, Out } from './ui';
import { t } from '../lib/lang';
import { serverText } from '../lib/server-text';

/** 2026-12-03 -> 12/2026 */
export const monthYear = (date: string) => date.replace(/^(\d{4})-(\d\d).*/, '$2/$1');

export type CountyStates = Record<string, RecentState>;

export function countyStatus(state: RecentState | undefined, days: number | null): { text: string; more: string; stopped?: boolean; busy?: boolean } {
  if (!state || state.phase === 'loading') return { text: t('查询中', 'Loading'), more: '', busy: true };
  if (state.phase === 'error' && state.outdated) return { text: t('要重启', 'Restart'), more: t('电脑上的 server.py 还是旧版，不支持不限时间。请重启它，再刷新页面。', 'server.py on the computer is an old version without all-time history. Restart it, then reload this page.') };
  if (state.phase === 'error') return { text: t('没连上', 'Failed'), more: t('官方来源这次没有返回数据，列表里缺这个县。', 'The official source returned no data this time, so this county is missing from the list.') };
  const { data } = state;
  const saved = data.saved_at && new Date(data.saved_at * 1000).toLocaleString(t('zh-CN', 'en-US'), { dateStyle: 'medium', timeStyle: 'short' });
  const more = [
    data.refresh_failed && t(`这次没更新成功，显示的是 ${saved ?? '之前'} 保存的数据。`, `The update failed. Showing data saved ${saved ?? 'earlier'}.`),
    data.truncated && t('数量太多，没有列全。', 'Too many results, so the list is not complete.'),
    data.later_checked === false && t('这次没查到后续检查，已通过的店可能没有标出来。', 'Later inspections could not be checked, so some places that have since passed may not be marked.'),
  ].filter(Boolean).join(t('', ' '));
  const last = formatDate(data.latest_inspection_date);
  if (days === null && data.latest_inspection_date && data.latest_inspection_date < windowStart(30)) {
    return { text: '', more: t(`公开数据停在 ${last}，之后的情况不知道。${more}`, `Public data stops at ${last}. Nothing is known after that. ${more}`) };
  }
  if (data.latest_inspection_date && data.latest_inspection_date < windowStart(days)) {
    return { text: t('停更', 'Stopped'), more: t(`公开数据停在 ${last}。这段时间没有数据，不等于没有问题。${more}`, `Public data stops at ${last}. No data for this period does not mean no problems. ${more}`), stopped: true };
  }
  return { text: '', more };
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
          <button
            key={c.id}
            type="button"
            aria-pressed={on}
            title={failed ? t('点击重试', 'Click to retry') : undefined}
            onClick={() => (failed ? onRetry(c.id) : onChange(on ? null : c.id))}
            className={clsx('inline-flex h-8 shrink-0 items-center gap-2 rounded-full border px-3 text-[13px] whitespace-nowrap transition-colors', on ? 'border-ink bg-ink text-surface' : 'border-line hover:border-muted', stopped && !on && 'border-dashed text-muted')}
          >
            {c.name.replace(/ County$/, '')}
            <span className={clsx('font-semibold', failed && 'text-alarm', busy && 'font-normal')}>{text || <Count value={counts[c.id] ?? 0} />}</span>
            {failed && <IconRefresh size={16} />}
          </button>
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

const legend = () => [
  [<Mark key="a" small kind="closure" />, label('closure')],
  [<Mark key="b" small kind="conditional_pass" />, label('conditional_pass')],
  [<Mark key="c" small kind="pass" />, label('pass')],
  [<Mark key="d" small kind="unknown" />, t('没有结果', 'No result')],
  [<Mark key="e" small kind="closure" done />, t('淡色绿圈：之后的检查已通过', 'Faded with green ring: passed a later inspection')],
  [<Mark key="f" small kind="pass" past />, t('黄圈：现在通过，近几次有过黄/红牌', 'Yellow ring: passing now, recently yellow or red')],
  [<Mark key="g" small kind="pass" badge="92" />, t('数字：Santa Clara 官方分数', 'Number: official Santa Clara score')],
  [<Mark key="h" small kind="pass" badge="≈86" guess />, t('≈ 虚线：估算分，非官方，只供粗略比较', '≈ dashed: unofficial estimate, for rough comparison only')],
] as const;

export function DataNotes({ counties, states, days }: { counties: County[]; states: CountyStates; days: number | null }) {
  return (
    <Popover.Root>
      <Popover.Trigger asChild><IconButton label={t('图例和数据说明', 'Legend and data notes')}><IconInfoCircle size={20} /></IconButton></Popover.Trigger>
      <Popover.Portal>
        <Popover.Content collisionPadding={12} sideOffset={8} align="start" className="floating scroller z-50 max-h-[min(640px,var(--radix-popover-content-available-height))] w-[min(380px,calc(100vw-24px))] rounded-2xl p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold">{t('图例', 'Legend')}</h2>
            <Popover.Close asChild><IconButton label={t('关闭', 'Close')} className="-my-1 -mr-2"><IconX size={20} /></IconButton></Popover.Close>
          </div>
          <ul className="mt-2 space-y-3 text-[13px]">{legend().map(([mark, text]) => <li key={text} className="flex items-center gap-3"><span className="flex w-9 justify-center">{mark}</span>{text}</li>)}</ul>
          <h2 className="mt-6 text-base font-bold">{t('各县数据', 'Data by county')}</h2>
          <p className="mt-1 text-[13px] text-muted">{t('各县规则不同，不能放在一起比分数。', 'Counties use different rules, so scores cannot be compared across counties.')}</p>
          <ul className="mt-1 divide-y divide-line text-[13px]">
            {counties.map((c) => {
              const { more } = c.recent ? countyStatus(states[c.id], days) : { more: t('只能单店查，所以不在近期列表里。', 'Single lookups only, so it is not in the recent list.') };
              return <li key={c.id} className="space-y-1 py-3"><h3 className="text-sm font-semibold">{c.name}</h3>{more && <p>{more}</p>}<p className="text-muted">{serverText(c.note)}</p><Out href={c.portal}>{t('官方查询页', 'Official search page')}</Out></li>;
            })}
          </ul>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
