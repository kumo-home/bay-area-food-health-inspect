import { IconAlertTriangleFilled, IconChevronRight, IconPointFilled } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { getHealth } from '../lib/api';
import { formatDate, fullAddress, mainViolations } from '../lib/places';
import type { Health, Place } from '../lib/types';
import { Mark, Tag } from './ui';

/** 严重违规的警示图标，读屏仍然念“严重” */
const Severe = () => <IconAlertTriangleFilled size={16} role="img" aria-label="严重" className="shrink-0 text-alarm" />;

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

  const found = health && health !== 'failed' ? mainViolations(health.inspections, p.kind) : null;
  const body = (
    <>
      <span className="flex gap-3">
        <span className="flex w-10 shrink-0 justify-center pt-1"><Mark kind={p.kind} badge={p.badge} done={!!p.passedOn} past={p.past} guess={p.guess} /></span>
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 font-semibold">{p.name}</span>
          <span className="tnum block text-[13px]">{p.tag && <span className="mr-1.5"><Tag kind={p.kind}>{p.tag}</Tag></span>}{p.summary}</span>
          {p.passedOn && <span className="mt-1 flex items-center gap-1.5 text-[13px]"><Tag kind="pass">已通过</Tag>{formatDate(p.passedOn)}</span>}
          {p.extra && <span className="block text-[13px]">{p.extra}</span>}
          <span className="line-clamp-2 text-[13px] text-muted">{p.away && `${p.away} · `}{fullAddress(p, health === 'failed' ? null : health)}</span>
        </span>
      </span>
      {p.id && !health && <span aria-label="正在读取违规" className="mt-3 block space-y-2 border-t border-line pt-3"><span className="skeleton block h-4 w-1/2" /><span className="skeleton block h-4" /><span className="skeleton block h-4 w-5/6" /></span>}
      {found && (
        <span className="mt-3 block border-t border-line pt-2 text-[13px]">
          <span className="tnum flex items-center justify-between font-semibold">
            {found.total ? `${found.total} 条违规` : '这次检查没有列出违规'}
            {found.critical > 0 && <span className="inline-flex items-center gap-1 text-alarm"><IconAlertTriangleFilled size={16} aria-hidden />{found.critical} 条严重</span>}
          </span>
          {found.top.map((v, i) => (
            <span key={i} className="mt-1 flex gap-2">
              <span className="flex h-5 shrink-0 items-center">{v.critical ? <Severe /> : <IconPointFilled size={16} aria-hidden className="text-muted" />}</span>
              <span className="line-clamp-2">{v.description || v.code}</span>
            </span>
          ))}
        </span>
      )}
      {onOpen && <span className="mt-3 flex items-center justify-between border-t border-line pt-2 font-semibold">{p.id ? '看全部检查记录' : '看详情'}<IconChevronRight size={16} /></span>}
    </>
  );
  const look = 'block w-[272px] rounded-2xl p-3 text-left text-ink floating';
  return onOpen ? <button type="button" onClick={onOpen} className={look}>{body}</button> : <div className={look}>{body}</div>;
}
