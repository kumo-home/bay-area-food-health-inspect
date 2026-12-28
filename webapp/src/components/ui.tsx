import { IconBuilding, IconBuildingStadium, IconCheck, IconExclamationMark, IconLoader2, IconMinus, IconShoppingCart, IconToolsKitchen2, IconX } from '@tabler/icons-react';
import NumberFlow from '@number-flow/react';
import clsx from 'clsx';
import { Switch as RadixSwitch } from 'radix-ui';
import { type ButtonHTMLAttributes, type ComponentProps, type CSSProperties, Fragment, type ReactNode, useEffect, useState } from 'react';
import { cardKinds, CARDS, EVENT_ICONS } from '../lib/events';
import { type GroupLook, groupLook } from '../lib/groups';
import type { EventType, Kind, Place, PlaceEvent, Tone } from '../lib/types';
import { t } from '../lib/lang';
import { Segmented } from './Segmented';

const INK: Record<Tone, string> = {
  closure: 'text-white',
  conditional_pass: 'text-[#2b2100]',
  unsatisfactory: 'text-white',
  noted: 'text-[#2b2100]',
  pass: 'text-white',
  unknown: 'text-white',
  excellent: 'text-white',
  good: 'text-[#0c2b1c]',
  okay: 'text-[#2b1f00]',
  improve: 'text-[#241200]', // White is too faint on orange: 3.4 to 1
  none: 'text-white',
};
// Only estimated scores have a dashed outline, and rated shops have none.
const OUTLINE: Partial<Record<Tone, string>> = { closure: 'border-red-card', conditional_pass: 'border-yellow-card', pass: 'border-green-card', unknown: 'border-gray-card' };
export const COLOR_NAME: Record<Kind, string> = { closure: 'red', conditional_pass: 'yellow', unsatisfactory: 'orange', noted: 'yellow', pass: 'green', unknown: 'gray' };
const FILL: Record<Tone, string> = { ...COLOR_NAME, excellent: 'excellent', good: 'good', okay: 'okay', improve: 'orange', none: 'gray' };
const GLYPH: Record<Kind, typeof IconX> = { closure: IconX, conditional_pass: IconExclamationMark, unsatisfactory: IconExclamationMark, noted: IconExclamationMark, pass: IconCheck, unknown: IconMinus };
const glyphOf = (tone: Tone) => (tone in GLYPH ? GLYPH[tone as Kind] : IconMinus);

/** Icon for violation types. 'Other' has no icon */
export function EventIcon({ type, size, thin }: { type: EventType; size: number; /** More detailed info */ thin?: boolean }) {
  const icon = EVENT_ICONS[type];
  return icon ? <svg aria-hidden width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={thin ? 1.5 : 2} strokeLinecap="round" strokeLinejoin="round" className="shrink-0">{icon.fill && <path d={icon.fill} fill="currentColor" stroke="none" />}<path d={icon.line} /></svg> : null;
}

/** Same icon shape as on the map */
export function Mark({ kind, badge = '', done, past, guess, small, event, alert }: { kind: Tone; badge?: string; done?: boolean; past?: boolean; guess?: boolean; small?: boolean; alert?: boolean; /** Plot violation types in event view */ event?: PlaceEvent }) {
  const Glyph = glyphOf(kind);
  if (event) return <Cards event={event} done={done} small={small} />;
  const radius = kind === 'closure' ? (small ? 0.375 : 0.5) : small ? 0.625 : 1;
  const ring = alert ? 'red' : past ? 'yellow' : done ? 'green' : '';
  const faded = done && `color-mix(in srgb, var(--color-${FILL[kind]}-card) 38%, var(--surface))`;
  return (
    <span
      aria-hidden
      className={clsx(
        'mark relative isolate inline-flex shrink-0 items-center justify-center font-semibold',
        small ? 'h-5 min-w-5 text-xs' : 'h-8 min-w-8 text-[13px]',
        badge.length > 2 && 'px-1',
        guess && `border-2 border-dashed bg-surface ${kind === 'closure' ? (small ? 'rounded-md' : 'rounded-lg') : 'rounded-full'} ${OUTLINE[kind]}`,
        done || guess ? 'text-ink' : INK[kind],
      )}
      style={guess && faded ? { backgroundColor: faded } : undefined}
    >
      {/* Drawn as SVG because CSS boxes snap to whole pixels, which makes a circle 1 px wider than high
          at some browser zoom levels. A failed latest visit has a white gap, as on the map. */}
      {!guess && (
        <svg className="absolute inset-0 -z-10 size-full overflow-visible">
          <rect width="100%" height="100%" style={{ rx: `${radius}rem`, fill: faded || `var(--color-${FILL[kind]}-card)`, stroke: '#fff', strokeWidth: alert ? 5 : 0, paintOrder: 'stroke' } as CSSProperties} />
        </svg>
      )}
      {ring && (
        <svg className={clsx('absolute -z-10 overflow-visible', guess ? '-inset-[5px] size-[calc(100%+10px)]' : '-inset-[3px] size-[calc(100%+6px)]')}>
          <rect width="100%" height="100%" style={{ rx: `calc(${radius}rem + 3px)`, fill: 'none', stroke: `var(--color-${ring}-card)`, strokeWidth: 2 } as CSSProperties} />
        </svg>
      )}
      {badge || <Glyph size={small ? 12 : 16} />}
    </span>
  );
}

const LOOK: Record<GroupLook, typeof IconX> = { market: IconShoppingCart, venue: IconBuildingStadium, office: IconBuilding, eat: IconToolsKitchen2 };
/** Worst first, clockwise from the top, as on the map */
const PARTS: [Tone, string][] = [['closure', 'red'], ['improve', 'orange'], ['okay', 'okay'], ['good', 'good'], ['excellent', 'excellent'], ['none', 'gray']];

/** A place with several permits: what it is, and around it a ring with the share of each rating. No score,
 * because the county gives none to the whole. */
export function GroupMark({ look, tones, warn, small }: { look: GroupLook; tones: Tone[]; warn?: boolean; small?: boolean }) {
  const Glyph = LOOK[look];
  const px = small ? 34 / 24 : 1; // One screen pixel in the drawing below
  let from = 0;
  // Each part runs on to the end and the next one covers it, so no seam shows between them.
  const ring = PARTS.flatMap(([tone, color]) => {
    const n = tones.filter((x) => x === tone).length;
    if (!n) return [];
    const part = <circle key={color} cx={17} cy={17} r={13.8} pathLength={1} fill="none" stroke={`var(--color-${color}-card)`} strokeWidth={4.2} strokeDasharray={from ? `${1 - from} 1` : undefined} strokeDashoffset={-from} transform="rotate(-90 17 17)" />;
    from += n / tones.length;
    return [part];
  });
  return (
    <span aria-hidden className={clsx('group-mark', small && 'small')}>
      <svg viewBox="0 0 34 34" className="absolute inset-0 -z-10 size-full overflow-visible">
        <circle cx={17} cy={17} r={17 + px} fill="rgb(10 16 22 / 0.12)" />
        <circle cx={17} cy={17} r={17} fill="#fff" />
        {ring}
        {warn && <><circle cx={34 - 3.5 * px} cy={3.5 * px} r={5.5 * px} fill="#fff" /><circle cx={34 - 3.5 * px} cy={3.5 * px} r={3.5 * px} fill="var(--color-red-card)" /></>}
      </svg>
      <Glyph size={small ? 11 : 16} stroke={2.2} />
    </span>
  );
}

export const PlaceMark = ({ place: p, small }: { place: Place; small?: boolean }) => p.group && p.members?.length && !p.event ? <GroupMark small={small} look={groupLook(p.group)} tones={p.members.map((m) => m.sign ?? m.kind)} warn={p.alert} /> : <Mark small={small} kind={p.sign ?? p.kind} badge={p.badge} done={!!p.passedOn || p.old} past={p.past} guess={p.guess} alert={p.alert} event={p.event} />;
export const PlaceTag = ({ place: p }: { place: Place }) => <Tag kind={p.sign ?? p.kind}>{p.tag}</Tag>;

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
            <span className={done ? 'text-ink' : kind === 'conditional_pass' || kind === 'noted' ? 'text-[#2b2100]' : 'text-white'}>{type === 'other' ? <Glyph size={small ? 12 : 16} /> : <EventIcon type={type} size={small ? 16 : 20} />}</span>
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
export function Tag({ kind, icon, children }: { kind: Tone | 'major'; icon?: ReactNode; children: ReactNode }) {
  return <span className={clsx('tone inline-flex h-5 shrink-0 items-center gap-1 rounded-md px-1.5 align-top text-xs font-semibold whitespace-nowrap', `tone-${kind}`)}>{icon}{children}</span>;
}
export function GradeTag({ kind, children }: { kind: Kind; children: ReactNode }) {
  const Glyph = GLYPH[kind];
  return <Tag kind={kind} icon={<span className="mark" aria-hidden><Glyph size={12} /></span>}>{children}</Tag>;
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
 * directly—otherwise it keeps scrolling. Also still while the list is hidden: the animated number
 * measures its width, which is 0 there, and would stay blank when the list comes back. */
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
