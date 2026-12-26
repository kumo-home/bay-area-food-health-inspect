import clsx from 'clsx';
import { eventName, EVENT_GROUPS } from '../lib/events';
import type { EventType } from '../lib/types';
import { EventIcon } from './ui';
import { t } from '../lib/lang';

/** Filter by violation type. Select none for all; a restaurant can count in multiple categories. */
export function EventFilter({ counts, value, onChange }: { counts: [EventType, number][]; value: EventType[]; onChange(v: EventType[]): void }) {
  const n = new Map(counts);
  return (
    <div role="group" aria-label={t('问题类型', 'Problem type')} className="space-y-1">
      <p className="text-[13px] text-muted">{t('问题类型', 'Problem type')}</p>
      <div className="space-y-2">
        {EVENT_GROUPS().map(([name, all]) => [name, all.filter((x) => n.has(x) || value.includes(x))] as const).filter(([, types]) => types.length > 0).map(([name, types]) => (
          <div key={name} role="group" aria-label={name} className="flex gap-2">
            <span aria-hidden className="w-12 shrink-0 text-[13px]/9 text-muted">{name}</span>
            <div className="flex min-w-0 flex-wrap gap-2">
              {types.map((x) => {
                const on = value.includes(x);
                return (
                  <button key={x} type="button" aria-pressed={on} onClick={() => onChange(on ? value.filter((y) => y !== x) : [...value, x])}
                    className={clsx('inline-flex min-h-9 items-center gap-1.5 rounded-full border px-2.5 text-[13px] whitespace-nowrap transition-colors', on ? 'border-ink bg-ink text-surface' : 'border-line hover:border-muted')}>
                    <EventIcon type={x} size={16} />{eventName(x)}<span className="font-semibold">{n.get(x) ?? 0}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
