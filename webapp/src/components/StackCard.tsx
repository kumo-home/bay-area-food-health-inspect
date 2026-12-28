import { IconX } from '@tabler/icons-react';
import { listedType } from '../lib/shop-types';
import { groupLine } from '../lib/groups';
import type { Place } from '../lib/types';
import { t } from '../lib/lang';
import { IconButton, PlaceMark, PlaceTag, Summary } from './ui';

/** Shops at one address: the marker on the map stands for all of them, so choose here. */
export function StackCard({ places, onPick, onClose }: { places: Place[]; onPick(key: string): void; onClose(): void }) {
  const where = places[0]!.where;
  return (
    <div className="floating w-[288px] overflow-hidden rounded-2xl text-ink">
      <div className="flex items-start gap-2 py-2 pr-1 pl-4">
        <p className="min-w-0 flex-1 pt-1">
          <b className="block font-semibold">{t(`这个地址有 ${places.length} 家`, `${places.length} places at this address`)}</b>
          <span className="block truncate text-[13px] text-muted">{where}</span>
        </p>
        <IconButton label={t('关闭', 'Close')} onClick={onClose}><IconX size={18} /></IconButton>
      </div>
      <ul className="scroller max-h-[min(264px,40vh)] border-t border-line">
        {places.map((p) => (
          <li key={p.key}>
            <button type="button" onClick={() => onPick(p.key)} className="row flex w-full gap-3 border-b border-line px-4 py-2.5 text-left">
              <span className="flex w-9 shrink-0 justify-center pt-1"><PlaceMark place={p} /></span>
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 font-semibold">{p.name}</span>
                <span className="block text-[13px]">{p.tag && <span className="mr-1.5"><PlaceTag place={p} /></span>}<Summary text={[p.summary, listedType(p.type)].filter(Boolean).join(' · ')} /></span>
                {p.members && !p.event && <span className="block text-[13px]">{groupLine(p)}</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
