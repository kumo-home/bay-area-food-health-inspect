import clsx from 'clsx';
import { t } from '../lib/lang';
import { signName, SIGNS } from '../lib/ratings';
import type { Sign } from '../lib/types';

const COLOR: Record<Sign, string> = { excellent: 'excellent', good: 'good', okay: 'okay', improve: 'orange', none: 'gray' };

/** Filter by the rating at the door. Select none for all. */
export function SignFilter({ counts, value, onChange }: { counts: Map<Sign, number> | null; value: Sign[]; onChange(v: Sign[]): void }) {
  return (
    <div role="group" aria-label={t('门口评级', 'Rating at the door')} className="space-y-1">
      <p className="text-[13px] text-muted">{t('门口评级', 'Rating at the door')}</p>
      <div className="flex flex-wrap gap-2">
        {SIGNS.map((x) => {
          const on = value.includes(x);
          return (
            <button key={x} type="button" aria-pressed={on} onClick={() => onChange(on ? value.filter((y) => y !== x) : [...value, x])}
              className={clsx('inline-flex min-h-9 items-center gap-1.5 rounded-full border px-2.5 text-[13px] whitespace-nowrap transition-colors', on ? 'border-ink bg-ink text-surface' : 'border-line hover:border-muted')}>
              <span aria-hidden className="size-3 rounded-full ring-1 ring-surface" style={{ background: `var(--color-${COLOR[x]}-card)` }} />{signName(x)}<span className="font-semibold">{counts?.get(x) ?? 0}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
