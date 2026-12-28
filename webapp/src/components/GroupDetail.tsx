import { IconArrowLeft, IconChevronRight, IconMapPin, IconX } from '@tabler/icons-react';
import clsx from 'clsx';
import { useEffect, useRef } from 'react';
import { groupLine, unitCount } from '../lib/groups';
import { t } from '../lib/lang';
import { googleMaps } from '../lib/open-in';
import { formatDate, fullAddress } from '../lib/places';
import type { Place } from '../lib/types';
import { HoldToCopy } from './HoldToCopy';
import { ShareMenu } from './ShareMenu';
import { IconButton, Out, PlaceMark, PlaceTag, Summary, Tag } from './ui';

const ROW = 'row flex w-full items-center gap-3 border-b border-line px-4 py-3 text-left';

/** A supermarket, office or stadium with several permits: choose the one to read. `rest` are those the event
 * view has nothing to show for. */
export function GroupDetail({ place: p, rest, sheet, onPick, onClose }: { place: Place; rest: Place[]; sheet: boolean; onPick(key: string): void; onClose(byKey: boolean): void }) {
  const close = useRef<HTMLButtonElement>(null);
  // Same as in Detail
  useEffect(() => { if (navigator.userActivation?.hasBeenActive !== false) close.current?.focus({ preventScroll: true }); }, [p.key]);
  const where = fullAddress(p);
  const address = where.replaceAll('\u00a0', ' ');
  const members = p.members!;
  const events = members.some((m) => m.event) || !members.length;
  return (
    <article aria-label={p.name} className="flex min-h-0 flex-1 flex-col">
      <header className={clsx('flex items-start gap-2 px-4', !sheet && 'pt-4')}>
        {sheet && <IconButton ref={close} label={t('返回列表', 'Back to list')} onClick={(e) => onClose(e.detail === 0)} className="-mt-1 -ml-2"><IconArrowLeft size={20} /></IconButton>}
        <div className="min-w-0 flex-1">
          <h2 className={clsx('text-xl leading-snug font-bold text-balance', !sheet && 'pt-1')}>{sheet ? <HoldToCopy text={p.name} label={t('复制店名', 'Copy name')} done={t('店名已复制', 'Name copied')}>{p.name}</HoldToCopy> : p.name}</h2>
          <p className="mt-1 text-sm text-ink/85">{sheet ? <HoldToCopy text={address} label={t('复制地址', 'Copy address')} done={t('地址已复制', 'Address copied')}>{where}</HoldToCopy> : where}</p>
        </div>
        {sheet && <ShareMenu place={p} address={address} />}
        {!sheet && <IconButton ref={close} label={t('关闭', 'Close')} onClick={(e) => onClose(e.detail === 0)} className="-mr-2"><IconX size={20} /></IconButton>}
      </header>
      <div className={clsx('scroller min-h-0 flex-1 pb-6', sheet ? 'pt-2' : 'pt-3')}>
        <div className="px-4 pb-3">
          <p className="text-sm">
            <b className="font-semibold">{unitCount(p.group!)}</b>
            {t('，县里分开检查、分开评级。', ', each inspected and rated on its own by the county.')}
            {events ? members.length ? t(`这段时间有 ${members.length} 个查到问题。`, ` Problems were found in ${members.length} during this period.`) : t('这段时间没有查到问题。', ' No problems were found during this period.') : ''}
          </p>
          {!events && <p className="mt-1 text-sm">{groupLine(p)}</p>}
          <p className="mt-3 text-[13px]"><Out href={googleMaps(p.name, address)}><IconMapPin size={16} />Google Maps</Out></p>
        </div>
        {members.length > 0 && (
          <ul className="border-t border-line">
            {members.map((m) => (
              <li key={m.key}>
                <button type="button" onClick={() => onPick(m.key)} className={ROW}>
                  <span className="flex w-10 shrink-0 justify-center"><PlaceMark place={m} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 font-semibold">{m.unit}</span>
                    <span className="block text-[13px]">{m.tag && <span className="mr-1.5"><PlaceTag place={m} /></span>}<Summary text={m.summary} /></span>
                    {m.passedOn && <span className="mt-1 flex items-center gap-1.5 text-[13px]"><Tag kind="pass">{t('已通过', 'Passed')}</Tag>{formatDate(m.passedOn)}</span>}
                    {m.extra && <span className="block text-[13px]">{m.extra}</span>}
                  </span>
                  <IconChevronRight size={16} aria-hidden className="shrink-0 text-muted" />
                </button>
              </li>
            ))}
          </ul>
        )}
        {rest.length > 0 && (
          <>
            <h3 className={clsx('px-4 pb-2 text-[13px] text-muted', members.length > 0 && 'pt-4')}>{t('没有符合当前条件的问题', 'Nothing that matches the current filters')}</h3>
            <ul className="border-t border-line">
              {rest.map((m) => (
                <li key={m.key}>
                  <button type="button" onClick={() => onPick(m.key)} className={ROW}>
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2">{m.unit}</span>
                      {m.last && <span className="block text-[13px] text-muted">{t(`最近检查 ${formatDate(m.last)}`, `Last inspected ${formatDate(m.last)}`)}</span>}
                    </span>
                    <IconChevronRight size={16} aria-hidden className="shrink-0 text-muted" />
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </article>
  );
}
