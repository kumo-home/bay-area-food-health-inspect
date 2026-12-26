import { IconAdjustmentsHorizontal } from '@tabler/icons-react';
import { Popover } from 'radix-ui';
import type { ReactNode } from 'react';
import { t } from '../lib/lang';

/** Show the number of non-default filters on the button. */
export function Filters({ changed, children }: { changed: number; children: ReactNode }) {
  return (
    <Popover.Root>
      <Popover.Trigger aria-label={changed ? t(`筛选，改了 ${changed} 项`, `Filters, ${changed} changed`) : t('筛选', 'Filters')} title={t('筛选', 'Filters')} className="inline-flex h-10 min-w-10 shrink-0 items-center justify-center gap-2 rounded-xl border border-line px-2 hover:border-muted data-[state=open]:bg-sunken">
        <IconAdjustmentsHorizontal size={20} />
        {changed > 0 && <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-ink px-1 text-xs font-semibold text-surface">{changed}</span>}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={8} collisionPadding={12} className="floating scroller z-50 max-h-[var(--radix-popover-content-available-height)] w-[360px] space-y-3 rounded-2xl p-4">{children}</Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
