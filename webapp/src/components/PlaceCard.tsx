import { IconAlertTriangleFilled, IconChevronRight, IconX } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { getHealth } from '../lib/api';
import { formatDate, fullAddress, mainViolations } from '../lib/places';
import type { Health, Place } from '../lib/types';
import { Mark, Summary, Tag } from './ui';
import { count, lang, t } from '../lib/lang';
import { zhTitle } from '../lib/violations';

/** 官方写的是要求本身（“洗手设施齐全”），不写没做到，所以每条前面用叉或警示图标标明，读屏念“未达标” */
const Unmet = ({ major }: { major: boolean }) => (major
  ? <IconAlertTriangleFilled size={16} role="img" aria-label={t('严重 · 未达标', 'Major, not met')} className="note-issue" />
  : <IconX size={16} stroke={2.5} role="img" aria-label={t('未达标', 'Not met')} className="text-muted" />);

/** 地图上一家店的小卡片。电脑上鼠标停住时出现，只看不点；手机上点图标出现，点卡片看全部记录 */
export function PlaceCard({ place: p, onOpen }: { place: Place; onOpen?(): void }) {
  const [health, setHealth] = useState<Health | 'failed' | null>(null);
  useEffect(() => {
    if (!p.id) return;
    let live = true;
    // 停一下才请求，鼠标扫过去的不算
    const timer = setTimeout(() => getHealth(p.id!).then((h) => live && setHealth(h), () => live && setHealth('failed')), onOpen ? 0 : 160);
    return () => { live = false; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.id]);

  const found = health && health !== 'failed' ? mainViolations(health.inspections, p.kind, p.event?.date) : null;
  const body = (
    <>
      <span className="flex gap-3">
        <span className="flex w-10 shrink-0 justify-center pt-1"><Mark kind={p.kind} badge={p.badge} done={!!p.passedOn} past={p.past} guess={p.guess} event={p.event} /></span>
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 font-semibold">{p.name}</span>
          <span className="block text-[13px]">{p.tag && <span className="mr-1.5"><Tag kind={p.kind}>{p.tag}</Tag></span>}<Summary text={p.summary} /></span>
          {p.passedOn && <span className="mt-1 flex items-center gap-1.5 text-[13px]"><Tag kind="pass">{t('已通过', 'Passed')}</Tag>{formatDate(p.passedOn)}</span>}
          {p.extra && <span className="block text-[13px]">{p.extra}</span>}
          <span className="line-clamp-2 text-[13px] text-muted">{p.away && `${p.away} · `}{fullAddress(p, health === 'failed' ? null : health)}</span>
        </span>
      </span>
      {p.id && !health && <span aria-label={t('正在读取违规', 'Loading violations')} className="mt-3 block space-y-2 border-t border-line pt-3"><span className="skeleton block h-4 w-1/2" /><span className="skeleton block h-4" /><span className="skeleton block h-4 w-5/6" /></span>}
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
      {onOpen && <span className="mt-3 flex items-center justify-between border-t border-line pt-2 font-semibold">{p.id ? t('看全部检查记录', 'See all inspections') : t('看详情', 'See details')}<IconChevronRight size={16} /></span>}
    </>
  );
  const look = 'block w-[272px] rounded-2xl p-3 text-left text-ink floating';
  return onOpen ? <button type="button" onClick={onOpen} className={look}>{body}</button> : <div className={look}>{body}</div>;
}
