import clsx from 'clsx';
import { Slider } from 'radix-ui';
import { useRef, useState } from 'react';
import { lang, t } from '../lib/lang';
import type { Span } from '../lib/use-match';

export function monthName(month: string, short = false): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  if (lang() === 'en') return new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'short', year: short ? undefined : 'numeric' });
  return short ? `${m}月` : `${y}年${m}月`;
}
/** Month range formatted for the selected locale, e.g. September–November 2026. */
export function spanName(months: string[], [from, to]: Span): string {
  const [a, b] = [months[from]!, months[to - 1]!];
  if (a === b) return monthName(a);
  const sameYear = a.slice(0, 4) === b.slice(0, 4);
  return lang() === 'en' ? `${monthName(a, sameYear)} – ${monthName(b)}` : `${monthName(a)} – ${monthName(b, sameYear)}`;
}

type Part = 'from' | 'to' | 'move';
/** How far an end can be grabbed outside (--out) and inside (--in) the selection. More for a finger, which also gets the year labels below */
const REACH = '[--out:16px] [--in:8px] pointer-coarse:[--out:28px] pointer-coarse:[--in:14px]';

/** Timeline: One bar per month, height = unconfirmed locations. The selected months are highlighted between two dashed lines:
 * drag a line to change that end, or drag the highlighted part to move the whole period. */
export function MonthRange({ months, bars, value, onChange }: { months: string[]; bars: number[]; value: Span; onChange(v: Span): void }) {
  const root = useRef<HTMLSpanElement>(null);
  const drag = useRef<{ part: Part; x: number; value: Span } | null>(null);
  const [held, setHeld] = useState<Part | null>(null);
  const most = Math.max(1, ...bars);
  const [from, to] = value;
  const total = months.length;
  const at = (n: number) => `${(n / total) * 100}%`;
  const ends = [{ part: 'from', label: t('从哪个月开始', 'First month'), month: months[from]! }, { part: 'to', label: t('到哪个月为止', 'Last month'), month: months[to - 1]! }] as const;

  const change = (next: Span) => { if (next[0] !== from || next[1] !== to) onChange(next); };
  const shifted = (part: Part, [a, b]: Span, by: number): Span => {
    if (part === 'from') return [Math.min(b - 1, Math.max(0, a + by)), b];
    if (part === 'to') return [a, Math.max(a + 1, Math.min(total, b + by))];
    const moved = Math.max(-a, Math.min(total - b, by));
    return [a + moved, b + moved];
  };
  // Radix keeps the keyboard and the labels. Its own dragging is off (preventDefault), because it makes the nearest end jump to the pointer
  const down = (e: React.PointerEvent<HTMLElement>) => {
    e.preventDefault();
    if (e.button !== 0) return;
    const box = root.current!.getBoundingClientRect();
    let part = (e.target as HTMLElement).dataset.part as Part | undefined;
    let start = value;
    if (!part) {
      // Outside the selection: the nearer end comes here
      const x = ((e.clientX - box.left) / box.width) * total;
      part = x < from ? 'from' : 'to';
      start = part === 'from' ? [Math.max(0, Math.floor(x)), to] : [from, Math.min(total, Math.ceil(x))];
      change(start);
    }
    drag.current = { part, x: e.clientX, value: start };
    setHeld(part);
    root.current!.setPointerCapture(e.pointerId);
    root.current!.querySelectorAll<HTMLElement>('[role=slider]')[part === 'to' ? 1 : 0]?.focus({ preventScroll: true });
  };
  const move = (e: React.PointerEvent<HTMLElement>) => {
    e.preventDefault();
    if (!drag.current) return;
    const { part, x, value: start } = drag.current;
    change(shifted(part, start, Math.round(((e.clientX - x) / root.current!.clientWidth) * total)));
  };
  const drop = () => {
    drag.current = null;
    setHeld(null);
  };
  return (
    <div data-base-ui-swipe-ignore>
      <Slider.Root
        ref={root} min={0} max={total} step={1} minStepsBetweenThumbs={1} value={[from, to]} onValueChange={([a, b]) => onChange([a!, b!])}
        onPointerDown={down} onPointerMove={move} onPointerUp={drop} onLostPointerCapture={drop}
        className={clsx('relative mt-1 block h-12 touch-none select-none', REACH, held === 'move' ? 'cursor-grabbing' : held ? 'cursor-ew-resize' : 'cursor-pointer')}
      >
        <span aria-hidden className="absolute inset-y-0 rounded-sm bg-ink/10" style={{ left: at(from), right: at(total - to) }} />
        <span aria-hidden className="absolute inset-0 flex items-end border-b border-line pt-1.5">
          {bars.map((n, i) => (
            <span key={months[i]} className="flex h-full min-w-0 flex-1 items-end px-px">
              <span className={clsx('w-full rounded-t-sm transition-colors', i >= from && i < to ? 'bg-ink' : 'bg-line')} style={{ height: n ? `${Math.max(8, (n / most) * 100)}%` : 0 }} />
            </span>
          ))}
        </span>
        {ends.map(({ part, label, month }) => (
          <Slider.Thumb key={part} aria-label={label} aria-valuetext={monthName(month)} className="relative block h-12 w-0">
            <span className={clsx('absolute inset-y-0 -left-px w-0.5', held === part ? 'bg-ink' : 'bg-[repeating-linear-gradient(var(--ink)_0_4px,transparent_4px_7px)]')} />
            {/* Fingers have no cursor that shows what can be dragged */}
            <span className={clsx('absolute -bottom-1.5 -left-1.5 hidden size-3 rounded-full border-2 border-ink pointer-coarse:block', held === part ? 'bg-ink' : 'bg-surface')} />
          </Slider.Thumb>
        ))}
        {/* What can be grabbed. An end reaches mostly outwards, so that a period of one month can still be moved */}
        {!held && (
          <span aria-hidden className="absolute inset-y-0" style={{ left: at(from), right: at(total - to) }}>
            <span data-part="move" className="absolute inset-0 cursor-grab" />
            <span data-part="from" className="absolute inset-y-0 left-[calc(-1*var(--out))] w-[calc(var(--out)+min(25%,var(--in)))] cursor-ew-resize pointer-coarse:-bottom-5" />
            <span data-part="to" className="absolute inset-y-0 right-[calc(-1*var(--out))] w-[calc(var(--out)+min(25%,var(--in)))] cursor-ew-resize pointer-coarse:-bottom-5" />
          </span>
        )}
      </Slider.Root>
      <div aria-hidden className="pointer-events-none relative mt-1 h-4 text-xs text-muted pointer-coarse:mt-2">
        {months.map((m, i) => m.endsWith('-01') && i < total - 1 && <span key={m} className="absolute" style={{ left: at(i) }}>{m.slice(0, 4)}</span>)}
      </div>
    </div>
  );
}
