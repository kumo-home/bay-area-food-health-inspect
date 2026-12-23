import { IconInfoCircle, IconRefresh, IconX } from '@tabler/icons-react';
import clsx from 'clsx';
import { Popover } from 'radix-ui';
import { formatDate, windowStart } from '../lib/places';
import type { County, RecentState } from '../lib/types';
import { Count, IconButton, Mark, Out } from './ui';

export type CountyStates = Record<string, RecentState>;

export function countyStatus(state: RecentState | undefined, days: number | null): { text: string; more: string; stopped?: boolean } {
  if (!state || state.phase === 'loading') return { text: '查询中', more: '' };
  if (state.phase === 'error' && state.outdated) return { text: '要重启', more: '电脑上的 server.py 还是旧版，不支持不限时间。请重启它，再刷新页面。' };
  if (state.phase === 'error') return { text: '没连上', more: '官方来源这次没有返回数据，列表里缺这个县。' };
  const { data } = state;
  const more = [
    data.refresh_failed && `这次没更新成功，显示的是 ${data.saved_at ? new Date(data.saved_at * 1000).toLocaleString('zh-CN', { dateStyle: 'medium', timeStyle: 'short' }) : '之前'} 保存的数据。`,
    data.truncated && '数量太多，没有列全。',
    data.later_checked === false && '这次没查到后续检查，已通过的店可能没有标出来。',
  ].filter(Boolean).join('');
  if (days === null && data.latest_inspection_date && data.latest_inspection_date < windowStart(30)) {
    return { text: '', more: `公开数据停在 ${formatDate(data.latest_inspection_date)}，之后的情况不知道。${more}` };
  }
  if (data.latest_inspection_date && data.latest_inspection_date < windowStart(days)) {
    return { text: '停更', more: `公开数据停在 ${formatDate(data.latest_inspection_date)}。这段时间没有数据，不等于没有问题。${more}`, stopped: true };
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
    <div className="flex flex-wrap gap-2" role="group" aria-label="按县筛选">
      {counties.filter((c) => c.recent).map((c) => {
        const failed = states[c.id]?.phase === 'error';
        const { text, stopped } = countyStatus(states[c.id], days);
        const on = value === c.id;
        return (
          <button
            key={c.id}
            type="button"
            aria-pressed={on}
            title={failed ? '点击重试' : undefined}
            onClick={() => (failed ? onRetry(c.id) : onChange(on ? null : c.id))}
            className={clsx('inline-flex h-8 shrink-0 items-center gap-2 rounded-full border px-3 text-[13px] whitespace-nowrap transition-colors', on ? 'border-ink bg-ink text-surface' : 'border-line hover:border-muted', stopped && !on && 'border-dashed text-muted')}
          >
            {c.name.replace(/ County$/, '')}
            <span className={clsx('tnum font-semibold', failed && 'text-alarm', text === '查询中' && 'font-normal')}>{text || <Count value={counts[c.id] ?? 0} />}</span>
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
      <p>各县公开数据里能查到的全部黄/红牌：</p>
      <ul className="tnum mt-1">
        {counties.filter((c) => c.recent).map((c) => {
          const s = states[c.id];
          const first = s?.phase === 'ready' ? s.data.items.flatMap((i) => i.events).reduce((a, e) => (e.date && e.date < a ? e.date : a), '9') : '';
          const end = s?.phase === 'ready' ? s.data.latest_inspection_date : null;
          const text = s?.phase === 'error' ? (s.outdated ? '要重启 server.py' : '没连上') : !first ? '查询中' : first === '9' ? '没有记录' : c.id === 'san_mateo' ? '只有最新结果仍是黄/红牌的' : `${first.slice(0, 7)} 起${end && end < windowStart(30) ? `，停在 ${end.slice(0, 7)}` : ''}`;
          return <li key={c.id} className="flex justify-between"><span>{c.name.replace(/ County$/, '')}</span><span>{text}</span></li>;
        })}
      </ul>
    </div>
  );
}

const LEGEND = [
  [<Mark key="a" small kind="closure" />, '红牌，关停'],
  [<Mark key="b" small kind="conditional_pass" />, '黄牌，有条件通过'],
  [<Mark key="c" small kind="pass" />, '绿牌，通过'],
  [<Mark key="d" small kind="unknown" />, '没有结果'],
  [<Mark key="e" small kind="closure" done />, '淡色绿圈：之后的检查已通过'],
  [<Mark key="f" small kind="pass" past />, '黄圈：现在通过，近几次有过黄/红牌'],
  [<Mark key="g" small kind="pass" badge="92" />, '数字：Santa Clara 官方分数'],
  [<Mark key="h" small kind="pass" badge="≈86" guess />, '≈ 虚线：估算分，非官方，只供粗略比较'],
] as const;

export function DataNotes({ counties, states, days }: { counties: County[]; states: CountyStates; days: number | null }) {
  return (
    <Popover.Root>
      <Popover.Trigger asChild><IconButton label="图例和数据说明"><IconInfoCircle size={20} /></IconButton></Popover.Trigger>
      <Popover.Portal>
        <Popover.Content collisionPadding={12} sideOffset={8} align="start" className="floating scroller z-50 max-h-[min(640px,var(--radix-popover-content-available-height))] w-[min(380px,calc(100vw-24px))] rounded-2xl p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold">图例</h2>
            <Popover.Close asChild><IconButton label="关闭" className="-mr-2"><IconX size={16} /></IconButton></Popover.Close>
          </div>
          <ul className="mt-2 space-y-3 text-[13px]">{LEGEND.map(([mark, text]) => <li key={text} className="flex items-center gap-3"><span className="flex w-9 justify-center">{mark}</span>{text}</li>)}</ul>
          <h2 className="mt-6 text-base font-bold">各县数据</h2>
          <p className="mt-1 text-[13px] text-muted">各县规则不同，不能放在一起比分数。</p>
          <ul className="mt-1 divide-y divide-line text-[13px]">
            {counties.map((c) => {
              const { more } = c.recent ? countyStatus(states[c.id], days) : { more: '只能单店查，所以不在近期列表里。' };
              return <li key={c.id} className="space-y-1 py-3"><h3 className="text-sm font-semibold">{c.name}</h3>{more && <p>{more}</p>}<p className="text-muted">{c.note}</p><Out href={c.portal}>官方查询页</Out></li>;
            })}
          </ul>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
