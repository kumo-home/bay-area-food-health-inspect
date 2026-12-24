import { IconAlertTriangleFilled, IconArrowLeft, IconExternalLink, IconFileText, IconMapPin, IconX } from '@tabler/icons-react';
import clsx from 'clsx';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { getHealth } from '../lib/api';
import { estimateText, formatDate, fullAddress, LABEL, SHORT, readable } from '../lib/places';
import type { County, Health, Inspection, Kind, Place, Violation } from '../lib/types';
import { Button, CARD, GradeTag, IconButton, Out, Tag } from './ui';

const BIG: Record<Kind, [string, string]> = {
  closure: ['红牌', '关停'],
  conditional_pass: ['黄牌', '有条件通过'],
  pass: ['绿牌', '通过'],
  unknown: ['无牌色', '官方没有给出牌色结果'],
};

function Estimated({ i, onCard }: { i: Inspection; onCard?: boolean }) {
  const e = i.estimate;
  if (!e) return null;
  if (e.score == null) return onCard ? null : <p className="mt-1 text-[13px] text-muted">无估算分：{e.reason}</p>;
  return (
    <p className={clsx('text-[13px]', !onCard && 'mt-1 text-muted')}>
      <b className="tnum">估算 {estimateText(e)}</b> 非官方。
      {!onCard && (e.basis === 'marked' ? '按记录里标明的严重违规，套用 Santa Clara 的扣分规则。' : '县里没标哪条严重，按违规类别和牌色推算。')}
    </p>
  );
}

/** 最近一次结果画成门口贴的那种牌子 */
function Placard({ i }: { i: Inspection }) {
  const [big, small] = BIG[i.result];
  return (
    <section className={clsx('rounded-2xl p-1', CARD[i.result])}>
      <div className="rounded-xl border-2 border-current/45 px-4 py-3">
        <p className="text-[13px] font-semibold">最近一次检查 · {formatDate(i.date)}</p>
        <div className="mt-2 flex items-end justify-between gap-3">
          <div>
            <p className="text-4xl leading-none font-bold">{big}</p>
            <p className="mt-2 font-semibold">{small}</p>
          </div>
          {i.score != null && <p className="tnum text-right text-4xl leading-none font-bold">{i.score}<span className="ml-1 text-sm font-normal">分</span></p>}
        </div>
        <div className="mt-2 empty:hidden"><Estimated i={i} onCard /></div>
      </div>
    </section>
  );
}

/** 手机上只占一行，位置留给检查记录 */
function Strip({ i }: { i: Inspection }) {
  return (
    <section className={clsx('rounded-xl px-3 py-2', CARD[i.result])}>
      <p className="tnum flex items-baseline justify-between gap-3"><b className="text-base">{LABEL[i.result]}{i.score != null && ` · ${i.score} 分`}</b><span className="shrink-0 text-[13px]">{formatDate(i.date)}</span></p>
      <Estimated i={i} onCard />
    </section>
  );
}

/** 长记录先露出两行，点一下看全文 */
function Clamped({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  if (text.length <= 120) return <p className="mt-0.5 text-[13px] text-muted">{text}</p>;
  return (
    <div className="mt-0.5 text-[13px] text-muted">
      <p className={open ? 'whitespace-pre-line' : 'line-clamp-2'}>{text}</p>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="font-normal text-ink underline decoration-line decoration-2 underline-offset-4 hover:decoration-ink">{open ? '收起' : '看全文'}</button>
    </div>
  );
}

function ViolationRow({ v }: { v: Violation }) {
  return (
    <li>
      <p>{v.critical && <span className="mr-2"><Tag kind="closure" icon={<IconAlertTriangleFilled size={12} aria-hidden />}>严重</Tag></span>}{v.description || v.code || '未写明'}</p>
      {v.comment && <Clamped text={v.comment} />}
    </li>
  );
}

function InspectionRow({ i }: { i: Inspection }) {
  const list = i.violations && [...i.violations].sort((a, b) => Number(!!b.critical) - Number(!!a.critical));
  return (
    <section id={`i-${i.inspection_id}`} className="scroll-mt-4 border-t border-line py-4">
      <h3 className="flex items-center gap-2 font-semibold">
        <span className="tnum">{formatDate(i.date)}</span>
        <GradeTag kind={i.result}>{LABEL[i.result]}</GradeTag>
        {i.score != null && <span className="tnum">{i.score} 分</span>}
      </h3>
      {i.type && <p className="mt-1 text-[13px] text-muted">{i.type}</p>}
      <Estimated i={i} />
      {!list ? <p className="mt-2 text-muted">违规明细暂时读不到。</p>
        : list.length ? <ul className="mt-3 space-y-3">{list.map((v, n) => <ViolationRow key={n} v={v} />)}</ul>
          : <p className="mt-2 text-muted">没有列出违规。</p>}
      {i.comment && <details className="mt-3 text-[13px]"><summary className="cursor-pointer text-muted hover:text-ink">检查员备注</summary><p className="mt-1 whitespace-pre-line text-muted">{i.comment}</p></details>}
      <Out href={i.report_url} className="mt-3 text-[13px]"><IconFileText size={16} />官方报告 PDF</Out>
    </section>
  );
}

/** 不替用户认定：列出登记门店，让用户选 */
function Candidates({ place, onChoose }: { place: Place; onChoose(id: string): Promise<void> }) {
  const [busy, setBusy] = useState('');
  const pick = (id: string) => {
    setBusy(id);
    onChoose(id).catch((e: Error) => toast.error(`没有读到：${e.message}`)).finally(() => setBusy(''));
  };
  return (
    <div>
      <p>{place.warning}。如果下面有一家就是它，点一下看检查记录：</p>
      <ul className="mt-3 space-y-2">
        {place.candidates.map((c) => (
          <li key={c.id}>
            <button type="button" disabled={!!busy} onClick={() => pick(c.id)} className="w-full rounded-xl bg-sunken px-4 py-3 text-left transition-colors hover:bg-line disabled:opacity-60">
              <span className="block font-semibold">{readable(c.name)}{busy === c.id && '，正在读取…'}</span>
              <span className="block text-[13px] text-muted">{readable(c.address ?? '')}</span>
            </button>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-[13px] text-muted">可能是这家店换过名字，也可能是同一地址以前或隔壁的店，请先核对再选。</p>
    </div>
  );
}

const LINK_TEXT: Record<string, string> = { facility_page: '官方门店页（全部检查）', portal_search: '到官方网站查这家店' };

export function Detail({ place, county, estimates, sheet, onClose, onChoose }: { place: Place; county: County | undefined; estimates: boolean; sheet: boolean; onClose(byKey: boolean): void; onChoose(id: string): Promise<void> }) {
  const [health, setHealth] = useState<Health | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const close = useRef<HTMLButtonElement>(null);
  const { id } = place;

  useEffect(() => {
    let live = true;
    setHealth(null);
    setError('');
    if (id) getHealth(id).then((h) => live && setHealth(h), (e: Error) => live && setError(e.message));
    return () => { live = false; };
  }, [id, attempt]);

  useEffect(() => { close.current?.focus({ preventScroll: true }); }, [place.key]);

  const list = (health?.inspections ?? []).map((i) => (estimates ? i : { ...i, estimate: null }));
  const official = health?.restaurant?.name;
  const where = [fullAddress(place, health), !sheet && county && !place.where.includes(county.name) && county.name].filter(Boolean).join(' · ');
  const maps = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${place.name} ${fullAddress(place, health).replace('\u00a0', ' ')}`)}`;
  // 链接和来源说明：电脑上在记录前面，手机上放到最后
  const about = (
    <>
      <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-[13px]">
        <Out href={maps}><IconMapPin size={16} />Google Maps</Out>
        {(health?.source_links ?? []).filter((s) => s.kind !== 'official_pdf').map((s) => <Out key={s.url} href={s.url}><IconExternalLink size={16} />{LINK_TEXT[s.kind] ?? '官方查询页'}</Out>)}
        {(!id || error) && <Out href={place.link}><IconExternalLink size={16} />官方查询页</Out>}
      </div>
      <div className="mt-4 space-y-2 text-[13px] text-muted empty:hidden">
        {official && official !== place.name && <p>官方登记名：{official}{health.restaurant?.address && `，${health.restaurant.address}`}</p>}
        {!sheet && place.warning && id && <p>{place.warning}</p>}
        {county && <p>{county.note}</p>}
      </div>
    </>
  );
  return (
    <article aria-label={place.name} className="flex min-h-0 flex-1 flex-col">
      <header className={clsx('flex items-start gap-2 px-4', sheet ? 'pb-2' : 'pt-4 pb-3')}>
        {sheet && <IconButton ref={close} label="返回列表" onClick={(e) => onClose(e.detail === 0)} className="-mt-1 -ml-2"><IconArrowLeft size={20} /></IconButton>}
        <div className="min-w-0 flex-1">
          <h2 className="text-xl leading-snug font-bold text-balance">{place.name}</h2>
          <p className="mt-0.5 text-[13px] text-muted">{where}{place.approx && ' · 位置按地址估算'}</p>
        </div>
        {!sheet && <IconButton ref={close} label="关闭" onClick={(e) => onClose(e.detail === 0)} className="-mt-1 -mr-2"><IconX size={20} /></IconButton>}
      </header>
      <div className="scroller min-h-0 flex-1 px-4 pb-6">
        {!id && place.candidates.length ? <Candidates place={place} onChoose={onChoose} />
          : !id ? <p>{place.summary}</p>
          : error ? <div className="space-y-3"><p>检查记录没有读到：{error}</p><Button onClick={() => setAttempt(attempt + 1)}>重试</Button></div>
            : !health ? <div aria-label="正在读取检查记录" className="space-y-4"><div className={clsx('skeleton', sheet ? 'h-10' : 'h-32')} /><div className="skeleton h-5 w-2/3" /><div className="skeleton h-5" /><div className="skeleton h-5 w-5/6" /></div>
              : list[0] ? (sheet ? <Strip i={list[0]} /> : <Placard i={list[0]} />)
                : <div className="space-y-3"><p>{health.message ? '官方来源暂时没有返回检查记录，请到官方页面核对。' : '没有检查记录。'}</p>{health.message && <Button onClick={() => setAttempt(attempt + 1)}>重试</Button>}</div>}

        {list.length > 1 && (
          <ol aria-label="历次结果，从新到旧" className={clsx('flex gap-2 overflow-x-auto p-0.5 pb-1', sheet ? 'mt-2' : 'mt-3')}>
            {list.map((i) => (
              <li key={i.inspection_id} className="min-w-16 flex-1">
                <button type="button" onClick={() => document.getElementById(`i-${i.inspection_id}`)?.scrollIntoView({ behavior: 'smooth' })} className={clsx('tone w-full rounded-lg px-1 py-1 transition-opacity hover:opacity-80', `tone-${i.result}`)}>
                  <span className="tnum block text-[13px] font-semibold">{i.score ?? SHORT[i.result]}</span>
                  <span className="tnum block text-xs">{i.date?.slice(0, 7) ?? '不明'}</span>
                </button>
              </li>
            ))}
          </ol>
        )}

        {sheet && place.warning && id && <p className="mt-2 text-[13px] text-muted">{place.warning}</p>}
        {!sheet && about}

        {list.length > 0 && (
          <div className={sheet ? 'mt-3' : 'mt-5'}>
            <h3 className={sheet ? 'sr-only' : 'pb-3 text-base font-bold'}>检查记录</h3>
            {list.map((i) => <InspectionRow key={i.inspection_id} i={i} />)}
            <p className="border-t border-line pt-4 text-[13px] text-muted">检查记录只反映当时的情况，不代表现在的状况。</p>
          </div>
        )}
        {sheet && about}
      </div>
    </article>
  );
}
