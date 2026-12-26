import { IconCheck, IconExclamationMark, IconLoader2, IconMinus, IconX } from '@tabler/icons-react';
import NumberFlow from '@number-flow/react';
import clsx from 'clsx';
import { Switch as RadixSwitch, ToggleGroup } from 'radix-ui';
import { type ButtonHTMLAttributes, type ComponentProps, type CSSProperties, Fragment, type ReactNode, useEffect, useState } from 'react';
import { cardKinds, CARDS, EVENT_ICONS } from '../lib/events';
import type { EventType, Kind, PlaceEvent } from '../lib/types';
import { t } from '../lib/lang';

const CARD: Record<Kind, string> = {
  closure: 'bg-red-card text-white',
  conditional_pass: 'bg-yellow-card text-[#2b2100]',
  pass: 'bg-green-card text-white',
  unknown: 'bg-gray-card text-white',
};
const OUTLINE: Record<Kind, string> = { closure: 'border-red-card', conditional_pass: 'border-yellow-card', pass: 'border-green-card', unknown: 'border-gray-card' };
export const COLOR_NAME: Record<Kind, string> = { closure: 'red', conditional_pass: 'yellow', pass: 'green', unknown: 'gray' };
const GLYPH = { closure: IconX, conditional_pass: IconExclamationMark, pass: IconCheck, unknown: IconMinus };

/** Icon for violation types. 'Other' has no icon */
export function EventIcon({ type, size, thin }: { type: EventType; size: number; /** More detailed info */ thin?: boolean }) {
  const icon = EVENT_ICONS[type];
  return icon ? <svg aria-hidden width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={thin ? 1.5 : 2} strokeLinecap="round" strokeLinejoin="round" className="shrink-0">{icon.fill && <path d={icon.fill} fill="currentColor" stroke="none" />}<path d={icon.line} /></svg> : null;
}

/** Same icon shape as on the map */
export function Mark({ kind, badge = '', done, past, guess, small, event }: { kind: Kind; badge?: string; done?: boolean; past?: boolean; guess?: boolean; small?: boolean; /** Plot violation types in event view */ event?: PlaceEvent }) {
  const Glyph = GLYPH[kind];
  if (event) return <Cards event={event} done={done} small={small} />;
  return (
    <span
      aria-hidden
      className={clsx(
        'mark inline-flex shrink-0 items-center justify-center font-semibold',
        small ? 'h-5 min-w-5 text-xs' : 'h-8 min-w-8 text-[13px]',
        badge.length > 2 && 'px-1',
        kind === 'closure' ? (small ? 'rounded-md' : 'rounded-lg') : 'rounded-full',
        guess ? `border-2 border-dashed bg-surface text-ink ${OUTLINE[kind]}` : CARD[kind],
        done && 'outline-2 outline-offset-2 outline-green-card',
        past && 'outline-2 outline-offset-2 outline-yellow-card',
      )}
      style={done ? { backgroundColor: `color-mix(in srgb, var(--color-${kind === 'closure' ? 'red' : 'yellow'}-card) 38%, var(--surface))`, color: 'var(--ink)' } : undefined}
    >
      {badge || <Glyph size={small ? 12 : 16} />}
    </span>
  );
}

/** Event view icon: One card per issue type, like a placard you unfold. Each card uses the color from
 * the inspection that found it. Hover to expand slightly. Historical events: semi-transparent, dashed
 * border. Not yet passed: red glow. Matches map/pins.ts rendering. */
function Cards({ event, done, small }: { event: PlaceEvent; done?: boolean; small?: boolean }) {
  const kinds = cardKinds(event);
  return (
    <span aria-hidden className={clsx('mark event-cards', small ? 'small' : '', done && 'past', event.live && 'live')} style={{ '--n': kinds.length } as CSSProperties}>
      {kinds.map((kind, back) => {
        const type = event.types[back]!;
        const Glyph = GLYPH[kind];
        return (
          <span key={type} style={{ color: `var(--color-${COLOR_NAME[kind]}-card)`, '--i': back, zIndex: CARDS - back } as CSSProperties}>
            <span className={done ? 'text-ink' : kind === 'conditional_pass' ? 'text-[#2b2100]' : 'text-white'}>{type === 'other' ? <Glyph size={small ? 12 : 16} /> : <EventIcon type={type} size={small ? 16 : 20} />}</span>
          </span>
        );
      })}
    </span>
  );
}

/** One-line summary. Short sections like date shouldn't be split in the middle. */
export function Summary({ text }: { text: string }) {
  const [first, ...rest] = text.split(' · ');
  return <>{first}{rest.map((x) => <Fragment key={x}> · <span className="whitespace-nowrap">{x}</span></Fragment>)}</>;
}

/** Placard mini-badge: light background, dark text; separate from adjacent solid icons. Use icon only
 * when no icon is nearby. */
export function Tag({ kind, icon, children }: { kind: Kind | 'major'; icon?: ReactNode; children: ReactNode }) {
  return <span className={clsx('tone inline-flex h-5 shrink-0 items-center gap-1 rounded-md px-1.5 align-top text-xs font-semibold whitespace-nowrap', `tone-${kind}`)}>{icon}{children}</span>;
}
export function GradeTag({ kind, children }: { kind: Kind; children: ReactNode }) {
  const Glyph = GLYPH[kind];
  return <Tag kind={kind} icon={<span className="mark" aria-hidden><Glyph size={12} /></span>}>{children}</Tag>;
}

export function Segmented<T extends string>({ value, onChange, options, label, small, tight }: { value: T; onChange: (v: T) => void; options: [T, ReactNode][]; label: string; small?: boolean; /** Short version: one setting per line in the config */ tight?: boolean }) {
  return (
    <ToggleGroup.Root type="single" value={value} onValueChange={(v) => v && onChange(v as T)} aria-label={label} className={clsx('flex bg-sunken', tight ? 'rounded-lg p-0.5' : 'rounded-xl p-1')}>
      {options.map(([v, text]) => (
        <ToggleGroup.Item
          key={v}
          value={v}
          className={clsx(
            'flex-1 whitespace-nowrap text-muted transition-colors hover:text-ink data-[state=on]:bg-surface data-[state=on]:font-semibold data-[state=on]:text-ink data-[state=on]:shadow-sm',
            tight ? 'h-7 rounded-md px-1 text-[13px] max-md:h-8' : small ? 'h-9 rounded-lg px-2 text-[13px]' : 'h-9 rounded-lg px-3',
          )}
        >
          {text}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );
}

/** Nearby: The setting in the list and the search bar is the same. */
export function Miles({ value, onChange, tight }: { value: string; onChange(v: string): void; tight?: boolean }) {
  return <Segmented small tight={tight} label={t('附近范围（英里）', 'Nearby range (miles)')} value={value} onChange={onChange} options={['0.5', '1', '3', '5', '10'].map((m) => [m, m])} />;
}

export function Switch({ checked, onChange, children, end }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode; /** Switch placed on the right */ end?: boolean }) {
  return (
    <label className={clsx('flex cursor-pointer items-center gap-2 text-[13px]', end ? 'min-h-8 flex-row-reverse justify-between max-md:min-h-9' : 'py-1')}>
      <RadixSwitch.Root checked={checked} onCheckedChange={onChange} className="h-5 w-8.5 shrink-0 rounded-full bg-gray-card/50 p-0.5 transition-colors data-[state=checked]:bg-ink">
        <RadixSwitch.Thumb className="block size-4 rounded-full bg-surface transition-transform data-[state=checked]:translate-x-3.5" />
      </RadixSwitch.Root>
      {children}
    </label>
  );
}

/** When toggling conditions, scroll numbers smoothly. Still: during typing search, switch
 * directly—otherwise it keeps scrolling. */
export function Count({ value, still }: { value: number; still?: boolean }) {
  return still ? <span>{value}</span> : <NumberFlow value={value} transformTiming={{ duration: 300, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }} />;
}

const SLOW_MS = 4000;
/** Ask official: spinning plus one sentence, long wait may mean official site is slow */
export function Asking({ className }: { className?: string }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <span role="status" className={clsx('flex items-start gap-2 text-[13px] text-muted', className)}>
      <span className="flex h-5 shrink-0 items-center"><IconLoader2 size={18} aria-hidden className="animate-spin" /></span>
      <span className="min-w-0">{slow ? t('比平时久，可能是官方网站比较慢，还在查…', 'Taking longer than usual. The official site may be slow. Still checking…') : t('正在查检查记录…', 'Loading inspections…')}</span>
    </span>
  );
}

export function Button({ primary, className, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { primary?: boolean }) {
  return (
    <button
      type="button"
      className={clsx(
        'inline-flex min-h-10 items-center justify-center gap-2 rounded-xl px-4 font-semibold transition-[opacity,background-color,transform] active:scale-[0.98] disabled:opacity-50',
        primary ? 'bg-ink text-surface hover:opacity-88' : 'bg-sunken text-ink hover:bg-line',
        className,
      )}
      {...props}
    />
  );
}

export function IconButton({ label, className, ...props }: ComponentProps<'button'> & { label: string }) {
  return <button type="button" aria-label={label} title={label} className={clsx('inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-muted transition-colors hover:bg-sunken hover:text-ink', className)} {...props} />;
}

/** External links only allow https */
export function Out({ href, children, className }: { href: string | null | undefined; children: ReactNode; className?: string }) {
  if (!href?.startsWith('https://')) return null;
  return <a href={href} target="_blank" rel="noopener noreferrer" className={clsx('inline-flex items-center gap-1 font-normal underline decoration-line decoration-2 underline-offset-4 hover:decoration-ink', className)}>{children}</a>;
}
