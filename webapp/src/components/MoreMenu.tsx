import { IconDots } from '@tabler/icons-react';
import { Popover } from 'radix-ui';
import { t } from '../lib/lang';

/** A few rarely used actions, grouped into one button */
export function MoreMenu({ items }: { items: { text: string; onClick(): void }[] }) {
  const name = t('更多', 'More');
  return (
    <Popover.Root>
      <Popover.Trigger aria-label={name} title={name} className="-my-2 -mr-2 inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-muted transition-colors hover:bg-sunken hover:text-ink data-[state=open]:bg-sunken max-md:size-10">
        <IconDots size={20} />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={8} collisionPadding={12} aria-label={name} className="floating fade z-50 min-w-48 rounded-2xl p-1.5 outline-none">
          {items.map((o) => <Popover.Close key={o.text} onClick={o.onClick} className="flex min-h-11 w-full items-center rounded-lg px-3 py-2 text-left transition-colors hover:bg-sunken active:bg-sunken">{o.text}</Popover.Close>)}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
