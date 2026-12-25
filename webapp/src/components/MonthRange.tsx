import clsx from 'clsx';
import { Slider } from 'radix-ui';
import { lang, t } from '../lib/lang';
import type { Span } from '../lib/use-match';

export function monthName(month: string, short = false): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  if (lang() === 'en') return new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'short', year: short ? undefined : 'numeric' });
  return short ? `${m}月` : `${y}年${m}月`;
}
/** '2026年9月 – 11月' */
export function spanName(months: string[], [from, to]: Span): string {
  const [a, b] = [months[from]!, months[to - 1]!];
  if (a === b) return monthName(a);
  const sameYear = a.slice(0, 4) === b.slice(0, 4);
  return lang() === 'en' ? `${monthName(a, sameYear)} – ${monthName(b)}` : `${monthName(a)} – ${monthName(b, sameYear)}`;
}

/** 时间线：一个月一根柱子，高度是还没确认的地点数。拖两头的把手选一段 */
export function MonthRange({ months, bars, value, onChange }: { months: string[]; bars: number[]; value: Span; onChange(v: Span): void }) {
  const most = Math.max(1, ...bars);
  const [from, to] = value;
  const ends = [{ label: t('从哪个月开始', 'First month'), month: months[from]! }, { label: t('到哪个月为止', 'Last month'), month: months[to - 1]! }];
  return (
    <div data-base-ui-swipe-ignore>
      <Slider.Root className="relative block h-12 cursor-pointer touch-none select-none" min={0} max={months.length} step={1} minStepsBetweenThumbs={1} value={[from, to]} onValueChange={([a, b]) => onChange([a!, b!])}>
        {/* 把手的中心离两头半个把手宽，柱子也让出这么多才对得齐 */}
        <span aria-hidden className="absolute inset-x-2.5 top-0 bottom-3 flex items-end">
          {bars.map((n, i) => (
            <span key={months[i]} className="flex h-full min-w-0 flex-1 items-end px-px">
              <span className={clsx('w-full rounded-t-sm transition-colors', i >= from && i < to ? 'bg-ink' : 'bg-line')} style={{ height: n ? `${Math.max(8, (n / most) * 100)}%` : 0 }} />
            </span>
          ))}
        </span>
        <Slider.Track className="absolute inset-x-0 bottom-2.25 h-0.5 bg-line"><Slider.Range className="absolute h-full bg-ink" /></Slider.Track>
        {ends.map(({ label, month }) => <Slider.Thumb key={label} aria-label={label} aria-valuetext={monthName(month)} className="mt-7 block size-5 rounded-full border-2 border-ink bg-surface" />)}
      </Slider.Root>
      <div aria-hidden className="relative mx-2.5 h-4 text-xs text-muted">
        {months.map((m, i) => m.endsWith('-01') && i < months.length - 1 && <span key={m} className="absolute" style={{ left: `${(i / months.length) * 100}%` }}>{m.slice(0, 4)}</span>)}
      </div>
    </div>
  );
}
