import { IconArrowsSort, IconCheck } from '@tabler/icons-react';
import clsx from 'clsx';
import { Popover } from 'radix-ui';
import { t } from '../lib/lang';

interface Props {
  options: { id: string; text: string }[];
  value: string;
  onChange(id: string): void;
  phone: boolean;
}

/** How to sort the list. Shows when there is something besides the default order: scores in the list, or a known
 * location (coordinate, address, or selected restaurant). */
export function SortMenu({ options, value, onChange, phone }: Props) {
  const name = t('排序', 'Sort');
  const now = options.find((o) => o.id === value)?.text;
  return (
    <Popover.Root>
      <Popover.Trigger aria-label={now ? t(`${name}，现在${now}`, `${name}, now ${now.toLowerCase()}`) : name} title={name} className={clsx('inline-flex shrink-0 items-center justify-center rounded-xl', phone ? 'h-9 w-10 bg-sunken' : 'size-10 border border-line hover:border-muted data-[state=open]:bg-sunken')}>
        <IconArrowsSort size={20} />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={8} collisionPadding={12} aria-label={name} className="floating fade scroller z-50 max-h-(--radix-popover-content-available-height) max-w-[min(320px,calc(100vw-24px))] min-w-56 rounded-2xl p-1.5 outline-none">
          {options.map((o) => (
            <Popover.Close key={o.id} aria-pressed={o.id === value} onClick={() => onChange(o.id)} className={clsx('flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors hover:bg-sunken active:bg-sunken', o.id === value && 'font-semibold')}>
              <span className="line-clamp-2 min-w-0 flex-1">{o.text}</span>
              <IconCheck size={16} className={clsx('shrink-0', o.id !== value && 'invisible')} />
            </Popover.Close>
          ))}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
