import { IconMapPinPlus } from '@tabler/icons-react';
import { t } from '../lib/lang';

/** Pin placement tooltip has the same appearance as the ZIP code selection tooltip. */
export function PinBar({ onCancel }: { onCancel(): void }) {
  return (
    <div className="floating glass flex h-12 items-center gap-2 rounded-2xl pr-1.5 pl-5">
      <IconMapPinPlus size={20} className="mr-1 shrink-0 text-muted" />
      <p role="status" className="min-w-0 flex-1 truncate">{t('拖动图钉，或点一下地图', 'Drag the pin or tap the map')}</p>
      <button type="button" onClick={onCancel} className="h-9 shrink-0 rounded-xl px-4 font-semibold hover:bg-sunken">{t('取消', 'Cancel')}</button>
    </div>
  );
}
