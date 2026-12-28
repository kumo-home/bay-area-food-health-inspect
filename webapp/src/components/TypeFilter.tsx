import clsx from 'clsx';
import { t } from '../lib/lang';
import { SHOP_TYPES, shopTypeName } from '../lib/shop-types';
import type { ShopType } from '../lib/types';

/** Filter by the sort of place. Select none for all. */
export function TypeFilter({ counts, value, onChange }: { counts: Map<ShopType, number> | null; value: ShopType[]; onChange(v: ShopType[]): void }) {
  return (
    <div role="group" aria-label={t('店铺类型', 'Type of place')} className="space-y-1">
      <p className="text-[13px] text-muted">{t('店铺类型', 'Type of place')}</p>
      <div className="flex flex-wrap gap-2">
        {SHOP_TYPES.map((x) => {
          const on = value.includes(x);
          return (
            <button key={x} type="button" aria-pressed={on} onClick={() => onChange(on ? value.filter((y) => y !== x) : [...value, x])}
              className={clsx('inline-flex min-h-9 items-center gap-1.5 rounded-full border px-2.5 text-[13px] whitespace-nowrap transition-colors', on ? 'border-ink bg-ink text-surface' : 'border-line hover:border-muted')}>
              {shopTypeName(x)}<span className="font-semibold">{counts?.get(x) ?? 0}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
