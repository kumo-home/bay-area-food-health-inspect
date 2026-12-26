import { IconAdjustmentsHorizontal, IconX } from '@tabler/icons-react';
import { Dialog } from 'radix-ui';
import type { ReactNode } from 'react';
import { Button, IconButton } from './ui';
import { t } from '../lib/lang';

interface Props {
  open: boolean;
  onOpen(v: boolean): void;
  /** Updated several conditions to display in buttons */
  changed: number;
  title: string;
  /** See 54 */
  done: string;
  children: ReactNode;
}

/** All filter options are here on mobile, with just one button on the list. */
export function FilterSheet({ open, onOpen, changed, title, done, children }: Props) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpen}>
      <Dialog.Trigger aria-label={changed ? t(`${title}，改了 ${changed} 项`, `${title}, ${changed} changed`) : title} className="inline-flex h-9 min-w-10 shrink-0 items-center justify-center gap-2 rounded-xl bg-sunken px-3">
        <IconAdjustmentsHorizontal size={20} />
        {changed > 0 && <span className="font-semibold">{changed}</span>}
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fade fixed inset-0 z-40 bg-black/40" />
        <Dialog.Content aria-describedby={undefined} className="rise fixed inset-x-0 bottom-0 z-50 flex max-h-[88%] flex-col rounded-t-2xl bg-surface pb-[env(safe-area-inset-bottom)]">
          <header className="flex items-center justify-between px-4 pt-3 pb-1">
            <Dialog.Title className="text-base font-bold">{title}</Dialog.Title>
            <Dialog.Close asChild><IconButton label={t('关闭', 'Close')} className="-mr-2"><IconX size={20} /></IconButton></Dialog.Close>
          </header>
          <div className="scroller min-h-0 flex-1 space-y-4 px-4 py-2">{children}</div>
          <div className="p-4"><Dialog.Close asChild><Button primary className="w-full">{done}</Button></Dialog.Close></div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
