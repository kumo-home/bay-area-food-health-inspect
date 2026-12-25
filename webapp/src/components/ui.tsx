import { IconCheck, IconExclamationMark, IconMinus, IconX } from '@tabler/icons-react';
import NumberFlow from '@number-flow/react';
import clsx from 'clsx';
import { Switch as RadixSwitch, ToggleGroup } from 'radix-ui';
import { type ButtonHTMLAttributes, type ComponentProps, type CSSProperties, Fragment, type ReactNode } from 'react';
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

/** 问题类型的图标。“其他”没有图标 */
export function EventIcon({ type, size, thin }: { type: EventType; size: number; /** 配细一点的字 */ thin?: boolean }) {
  const icon = EVENT_ICONS[type];
  return icon ? <svg aria-hidden width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={thin ? 1.5 : 2} strokeLinecap="round" strokeLinejoin="round" className="shrink-0">{icon.fill && <path d={icon.fill} fill="currentColor" stroke="none" />}<path d={icon.line} /></svg> : null;
}

/** 和地图上的图标同一套形状 */
export function Mark({ kind, badge = '', done, past, guess, small, event }: { kind: Kind; badge?: string; done?: boolean; past?: boolean; guess?: boolean; small?: boolean; /** 事件视图里画问题类型 */ event?: PlaceEvent }) {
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

/** 事件视图的图标：一类问题一张卡片，像手里的牌一样展开，每张用查到它那次的牌色，鼠标停在那一行时再展开一点。历史事件半透明、虚线边，还没看到通过的带红光。和 map/pins.ts 里画的一样 */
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

/** 一行摘要。日期这类短的一节不从中间断开 */
export function Summary({ text }: { text: string }) {
  const [first, ...rest] = text.split(' · ');
  return <>{first}{rest.map((x) => <Fragment key={x}> · <span className="whitespace-nowrap">{x}</span></Fragment>)}</>;
}

/** 牌色小标签：淡底深字，和旁边的实心图标分开主次。icon 只在旁边没有图标时用 */
export function Tag({ kind, icon, children }: { kind: Kind | 'major'; icon?: ReactNode; children: ReactNode }) {
  return <span className={clsx('tone inline-flex h-5 shrink-0 items-center gap-1 rounded-md px-1.5 align-top text-xs font-semibold whitespace-nowrap', `tone-${kind}`)}>{icon}{children}</span>;
}
export function GradeTag({ kind, children }: { kind: Kind; children: ReactNode }) {
  const Glyph = GLYPH[kind];
  return <Tag kind={kind} icon={<span className="mark" aria-hidden><Glyph size={12} /></span>}>{children}</Tag>;
}

export function Segmented<T extends string>({ value, onChange, options, label, small, tight }: { value: T; onChange: (v: T) => void; options: [T, ReactNode][]; label: string; small?: boolean; /** 设置里一行一项用的矮版本 */ tight?: boolean }) {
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

/** 附近范围：设置里和搜索栏里是同一个设置 */
export function Miles({ value, onChange, tight }: { value: string; onChange(v: string): void; tight?: boolean }) {
  return <Segmented small tight={tight} label={t('附近范围（英里）', 'Nearby range (miles)')} value={value} onChange={onChange} options={['0.5', '1', '3', '5', '10'].map((m) => [m, m])} />;
}

export function Switch({ checked, onChange, children, end }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode; /** 开关放在右边 */ end?: boolean }) {
  return (
    <label className={clsx('flex cursor-pointer items-center gap-2 text-[13px]', end ? 'min-h-8 flex-row-reverse justify-between max-md:min-h-9' : 'py-1')}>
      <RadixSwitch.Root checked={checked} onCheckedChange={onChange} className="h-5 w-8.5 shrink-0 rounded-full bg-gray-card/50 p-0.5 transition-colors data-[state=checked]:bg-ink">
        <RadixSwitch.Thumb className="block size-4 rounded-full bg-surface transition-transform data-[state=checked]:translate-x-3.5" />
      </RadixSwitch.Root>
      {children}
    </label>
  );
}

/** 切换条件时数字滚动过去。still：打字搜索时直接换，不然会一直在滚 */
export function Count({ value, still }: { value: number; still?: boolean }) {
  return still ? <span>{value}</span> : <NumberFlow value={value} transformTiming={{ duration: 300, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }} />;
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

/** 外部链接只放行 https */
export function Out({ href, children, className }: { href: string | null | undefined; children: ReactNode; className?: string }) {
  if (!href?.startsWith('https://')) return null;
  return <a href={href} target="_blank" rel="noopener noreferrer" className={clsx('inline-flex items-center gap-1 font-normal underline decoration-line decoration-2 underline-offset-4 hover:decoration-ink', className)}>{children}</a>;
}
