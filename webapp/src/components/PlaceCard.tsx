import { IconAlertTriangleFilled, IconChevronRight, IconX } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { getHealth } from '../lib/api';
import { formatDate, fullAddress, mainViolations } from '../lib/places';
import { listedType } from '../lib/shop-types';
import { groupLine, unitCount } from '../lib/groups';
import type { Health, Place } from '../lib/types';
import { Asking, Button, PlaceMark, PlaceTag, Summary, Tag } from './ui';
import { count, lang, t } from '../lib/lang';
import { zhTitle } from '../lib/violations';

/** Officially states the requirement (e.g., 'handwashing facilities available'), not what's missing. So
 * each entry uses a cross or warning icon, with screen reader announcing 'not met'. */
const Unmet = ({ major }: { major: boolean }) => (major
  ? <IconAlertTriangleFilled size={16} role="img" aria-label={t('严重 · 未达标', 'Major, not met')} className="note-issue" />
  : <IconX size={16} stroke={2.5} role="img" aria-label={t('未达标', 'Not met')} className="text-muted" />);

/** Mini card for a restaurant on the map. Appears when mouse hovers on desktop (view only, no click);
 * taps icon on mobile to open full record. */
export function PlaceCard({ place: p, onOpen }: { place: Place; onOpen?(): void }) {
  const [health, setHealth] = useState<Health | 'failed' | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!p.id) return;
    let live = true;
    // Debounce requests; only count visits when mouse hovers over a restaurant.
    const timer = setTimeout(() => getHealth(p.id!).then((h) => live && setHealth(h), () => live && setHealth('failed')), onOpen ? 0 : 160);
    return () => { live = false; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.id, attempt]);

  const found = health && health !== 'failed' ? mainViolations(health.inspections, p.kind, p.event?.date) : null;
  // Official didn't respond, or provided check only, no violations
  const failed = health === 'failed' || health?.status === 'source_unavailable' || (health?.status === 'partial' && !found);
  const retry = () => { setHealth(null); setAttempt(attempt + 1); };
  const look = 'relative block w-[272px] rounded-2xl p-3 text-left text-ink floating';
  return (
    <div className={look}>
      <span className="flex gap-3">
        <span className="flex w-10 shrink-0 justify-center pt-1"><PlaceMark place={p} /></span>
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 font-semibold">{p.name}</span>
          <span className="block text-[13px]">{p.tag && <span className="mr-1.5"><PlaceTag place={p} /></span>}<Summary text={p.summary} /></span>
          {p.members && !p.event && <span className="block text-[13px]">{groupLine(p)}</span>}
          {p.passedOn && <span className="mt-1 flex items-center gap-1.5 text-[13px]"><Tag kind="pass">{t('已通过', 'Passed')}</Tag>{formatDate(p.passedOn)}</span>}
          {p.extra && <span className="block text-[13px]">{p.extra}</span>}
          <span className="line-clamp-2 text-[13px] text-muted">{p.away && `${p.away} · `}{listedType(p.type) && <><span className="text-ink">{listedType(p.type)}</span> · </>}{fullAddress(p, health === 'failed' ? null : health)}</span>
        </span>
      </span>
      {p.id && !health && <Asking className="mt-3 border-t border-line pt-3" />}
      {failed && (
        <span role="status" className="mt-3 block border-t border-line pt-3 text-[13px]">
          <span className="block">{health === 'failed' ? t('没有读到检查记录，请检查网络后再试。', 'Inspections could not be loaded. Check your connection and try again.') : t('官方网站太慢或连不上，没有读到违规。', 'The official site is slow or not responding, so violations could not be loaded.')}</span>
          {onOpen && <Button onClick={retry} className="relative z-10 mt-2 w-full">{t('重试', 'Retry')}</Button>}
        </span>
      )}
      {found && (
        <span className="mt-3 block border-t border-line pt-2 text-[13px]">
          <span className="flex items-center justify-between font-semibold">
            {found.total ? t(`${found.total} 项要求未达标`, `${count(found.total, 'requirement')} not met`) : t('这次检查没有列出违规', 'No violations listed')}
            {found.critical > 0 && <span className="inline-flex items-center gap-1 note-issue"><IconAlertTriangleFilled size={16} aria-hidden />{t(`${found.critical} 项严重`, `${found.critical} major`)}</span>}
          </span>
          {found.top.map((v, i) => (
            <span key={i} className="mt-1 flex gap-2">
              <span className="flex h-5 shrink-0 items-center"><Unmet major={!!v.critical} /></span>
              <span className="line-clamp-2">{lang() === 'zh' && zhTitle(v) || v.description || v.code}</span>
            </span>
          ))}
        </span>
      )}
      {/* Click area covers the entire card; retry button overlays atop. */}
      {onOpen && <button type="button" onClick={onOpen} className="mt-3 flex w-full items-center justify-between border-t border-line pt-2 text-left font-semibold after:absolute after:inset-0 after:rounded-2xl">{p.id ? t('看全部检查记录', 'See all inspections') : p.group && p.members ? t(`看 ${unitCount(p.group)}`, `See ${unitCount(p.group)}`) : t('看详情', 'See details')}<IconChevronRight size={16} aria-hidden /></button>}
    </div>
  );
}
