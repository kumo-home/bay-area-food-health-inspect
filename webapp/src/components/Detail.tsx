import { IconAlertTriangleFilled, IconArrowLeft, IconExternalLink, IconFileText, IconMapPin, IconX } from '@tabler/icons-react';
import clsx from 'clsx';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { getHealth } from '../lib/api';
import { estimateText, formatDate, fullAddress, label, points, readable, short } from '../lib/places';
import type { County, Health, Inspection, Kind, Place, Violation } from '../lib/types';
import { monthYear } from './Counties';
import { Button, CARD, GradeTag, IconButton, Out, Tag } from './ui';
import { count, lang, t } from '../lib/lang';
import { REDACTED, serverText } from '../lib/server-text';
import { highlight, type SectionKind, sections } from '../lib/notes';
import { BUILT_IN, googleLink, translate } from '../lib/translate';
import { zhTitle, zhType } from '../lib/violations';

/** 演示数据是中文的。隐藏邮箱的标记是服务器加的，不算 */
const isChinese = (text: string) => /[\u4e00-\u9fff]/.test(text.replaceAll(REDACTED, ''));

const big = (kind: Kind): [string, string] => ({
  closure: [t('红牌', 'Red'), t('关停', 'Closed')],
  conditional_pass: [t('黄牌', 'Yellow'), t('有条件通过', 'Conditional pass')],
  pass: [t('绿牌', 'Green'), t('通过', 'Pass')],
  unknown: [t('无牌色', 'None'), t('官方没有给出牌色结果', 'No official placard result')],
} as Record<Kind, [string, string]>)[kind];

function Estimated({ i, onCard }: { i: Inspection; onCard?: boolean }) {
  const e = i.estimate;
  if (!e) return null;
  if (e.score == null) return onCard ? null : <p className="mt-1 text-[13px] text-muted">{t('无估算分：', 'No estimate: ')}{serverText(e.reason ?? '')}</p>;
  return (
    <p className={clsx('text-[13px]', !onCard && 'mt-1 text-muted')}>
      <b>{t('估算', 'Estimate')} {estimateText(e)}</b> {t('非官方。', 'Unofficial. ')}
      {!onCard && (e.basis === 'marked' ? t('按记录里标明的严重违规，套用 Santa Clara 的扣分规则。', 'Santa Clara’s deductions applied to the major violations marked in the record.') : t('县里没标哪条严重，按违规类别和牌色推算。', 'The county does not mark major violations, so this is inferred from violation categories and placard color.'))}
    </p>
  );
}

/** 最近一次结果画成门口贴的那种牌子 */
function Placard({ i }: { i: Inspection }) {
  const [color, meaning] = big(i.result);
  return (
    <section className={clsx('rounded-2xl p-1', CARD[i.result])}>
      <div className="rounded-xl border-2 border-current/45 px-4 py-3">
        <p className="text-[13px] font-semibold">{t('最近一次检查', 'Latest inspection')} · {formatDate(i.date)}</p>
        <div className="mt-2 flex items-end justify-between gap-3">
          <div>
            <p className="text-4xl leading-none font-bold">{color}</p>
            <p className="mt-2 font-semibold">{meaning}</p>
          </div>
          {i.score != null && <p className="text-right text-4xl leading-none font-bold">{i.score}<span className="ml-1 text-sm font-normal">{t('分', '/ 100')}</span></p>}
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
      <p className="flex items-baseline justify-between gap-3"><b className="text-base">{label(i.result)}{i.score != null && ` · ${points(i.score)}`}</b><span className="shrink-0 text-[13px]">{formatDate(i.date)}</span></p>
      <Estimated i={i} onCard />
    </section>
  );
}

const LINK = 'font-normal text-ink underline decoration-line decoration-2 underline-offset-4 hover:decoration-ink disabled:text-muted disabled:no-underline';

/** 官方的英文原文。长的先露出两行，点“全文”展开。标上 lang 让浏览器和读屏软件认得出是英文 */
function Clamped({ text, all = false, children }: { text: string; all?: boolean; children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const long = !all && text.length > 120;
  return (
    <div className="mt-0.5 text-[13px] text-muted">
      <p lang={isChinese(text) ? undefined : 'en'} className={long && !open ? 'line-clamp-2' : 'whitespace-pre-line'}>{text}</p>
      <div className="flex flex-wrap gap-x-4 empty:hidden">
        {long && <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={LINK}>{open ? t('收起', 'Show less') : t('全文', 'Full text')}</button>}
        {children}
      </div>
    </div>
  );
}

const heading = (kind: SectionKind) => ({ found: '', required: t('要求', 'Required'), corrected: t('已当场改正', 'Corrected on site'), interim: t('临时办法', 'Interim fix') })[kind];

/** 一条违规的备注：查到的情况用正文色并标出重点，要求和处理用灰色小字跟在后面 */
function Finding({ text, children }: { text: string; children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const parts = sections(text);
  const long = parts.length > 3 || parts.some((s) => s.text.length > (s.kind === 'found' ? 200 : 110));
  const shown = open ? parts : parts.slice(0, 3);
  return (
    <div className="mt-2 space-y-2 text-[13px] text-muted">
      {shown.map((s, n) => (
        <p key={n} lang={isChinese(s.text) ? undefined : 'en'} className={clsx(s.kind === 'found' && 'text-sm text-ink', long && !open ? (s.kind === 'found' ? 'line-clamp-4' : 'line-clamp-2') : 'whitespace-pre-line')}>
          {s.kind === 'found' ? highlight(s.text).map((p, k) => (p.tone ? <b key={k} className={clsx('font-semibold', p.tone === 'issue' ? 'note-issue' : 'note-measure')}>{p.text}</b> : p.text))
            : <><span lang={lang() === 'zh' ? 'zh' : 'en'} className="mr-2 text-ink">{heading(s.kind)}</span>{s.text}</>}
        </p>
      ))}
      <div className="flex flex-wrap gap-x-4 empty:hidden">
        {long && <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={LINK}>{open ? t('收起', 'Show less') : t('全文', 'Full text')}</button>}
        {children}
      </div>
    </div>
  );
}

/** 检查员手写的备注。中文界面下点“翻译”才翻，用浏览器自带的翻译；浏览器没有就链接到 Google 翻译 */
function Note({ text, all }: { text: string; all?: boolean }) {
  const [zh, setZh] = useState('');
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState('');
  const [failed, setFailed] = useState(false);
  const body = (original: string, actions?: ReactNode) => (all ? <Clamped text={original} all>{actions}</Clamped> : <Finding text={original}>{actions}</Finding>);
  if (lang() === 'en' || isChinese(text)) return body(serverText(text));
  const run = async () => {
    if (zh) return setShown(!shown);
    setBusy('正在准备翻译…');
    try {
      setZh(await translate(text, (loaded) => setBusy(loaded < 1 ? `正在下载语言包 ${Math.floor(loaded * 100)}%` : '正在翻译…')));
      setShown(true);
    } catch {
      setFailed(true);
    }
    setBusy('');
  };
  return (
    <>
      {body(text, <>
        {BUILT_IN && !failed ? <button type="button" disabled={!!busy} aria-live="polite" onClick={run} className={LINK}>{busy || (shown ? '收起译文' : '翻译')}</button>
          : <a href={googleLink(text)} target="_blank" rel="noreferrer" className={LINK}>用 Google 翻译打开</a>}
        {failed && <span role="status">浏览器没有翻译成功</span>}
      </>)}
      {shown && <div className="mt-1 rounded-lg bg-sunken px-3 py-2 text-[13px]"><p className="whitespace-pre-line">{zh}</p><p className="mt-1 text-xs text-muted">浏览器机器翻译，可能不准</p></div>}
    </>
  );
}

function ViolationRow({ v }: { v: Violation }) {
  const zh = lang() === 'zh' ? zhTitle(v) : null;
  const original = v.description || v.code;
  return (
    <li className="py-4">
      {/* 官方写的是要求本身，不写没做到，所以每条都标明 */}
      <p className="font-semibold"><span className="mr-2">{v.critical ? <Tag kind="major" icon={<IconAlertTriangleFilled size={12} aria-hidden />}>{t('严重 · 未达标', 'Major, not met')}</Tag> : <Tag kind="unknown" icon={<span className="mark" aria-hidden><IconX size={12} /></span>}>{t('未达标', 'Not met')}</Tag>}</span>{zh ?? original ?? t('未写明', 'Not stated')}</p>
      {zh && original && <Clamped text={original} />}
      {v.comment && <Note text={v.comment} />}
    </li>
  );
}

/** 有的县检查类型全是大写（ROUTINE INSPECTION），改成句首大写 */
const sentence = (s: string) => (/\p{Ll}/u.test(s) ? s : s.charAt(0) + s.slice(1).toLowerCase());

function InspectionRow({ i }: { i: Inspection }) {
  const list = i.violations && [...i.violations].sort((a, b) => Number(!!b.critical) - Number(!!a.critical));
  return (
    <section id={`i-${i.inspection_id}`} className="scroll-mt-4 border-t border-line py-4">
      <h3 className="flex items-center gap-2 font-semibold">
        <span>{formatDate(i.date)}</span>
        <GradeTag kind={i.result}>{label(i.result)}</GradeTag>
        {i.score != null && <span>{points(i.score)}</span>}
      </h3>
      {i.type && <p className="mt-1 text-[13px] text-muted">{lang() === 'zh' ? zhType(i.type) : sentence(i.type)}</p>}
      <Estimated i={i} />
      {!list ? <p className="mt-2 text-muted">{t('违规明细暂时读不到。', 'Violation details are not available right now.')}</p>
        : list.length ? <><h4 className="mt-3 font-semibold">{t(`${list.length} 项要求未达标`, `${count(list.length, 'requirement')} not met`)}</h4><ul className="divide-y divide-line">{list.map((v, n) => <ViolationRow key={n} v={v} />)}</ul></>
          : <p className="mt-2 text-muted">{t('没有列出违规。', 'No violations listed.')}</p>}
      {i.comment && <details className="mt-3 text-[13px]"><summary className="cursor-pointer text-muted hover:text-ink">{t('检查员备注', 'Inspector’s notes')}</summary><Note text={i.comment} all /></details>}
      <Out href={i.report_url} className="mt-3 text-[13px]"><IconFileText size={16} />{t('官方报告 PDF', 'Official report (PDF)')}</Out>
    </section>
  );
}

/** 不替用户认定：列出登记门店，让用户选 */
function Candidates({ place, onChoose }: { place: Place; onChoose(id: string): Promise<void> }) {
  const [busy, setBusy] = useState('');
  const pick = (id: string) => {
    setBusy(id);
    onChoose(id).catch((e: Error) => toast.error(`${t('没有读到：', 'Could not load: ')}${e.message}`)).finally(() => setBusy(''));
  };
  return (
    <div>
      <p>{place.warning}{t('。如果下面有一家就是它，点一下看检查记录：', '. If one of these is the right place, choose it to see its inspections:')}</p>
      <ul className="mt-3 space-y-2">
        {place.candidates.map((c) => (
          <li key={c.id}>
            <button type="button" disabled={!!busy} onClick={() => pick(c.id)} className="w-full rounded-xl bg-sunken px-4 py-3 text-left transition-colors hover:bg-line disabled:opacity-60">
              <span className="block font-semibold">{readable(c.name)}{busy === c.id && t('，正在读取…', ', loading…')}</span>
              <span className="block text-[13px] text-muted">{readable(c.address ?? '')}</span>
            </button>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-[13px] text-muted">{t('可能是这家店换过名字，也可能是同一地址以前或隔壁的店，请先核对再选。', 'It may be the same place under another name, or a former or neighboring business at this address. Please check before choosing.')}</p>
    </div>
  );
}

const linkText = (kind: string) => (kind === 'facility_page' ? t('官方门店页（全部检查）', 'Official page (all inspections)') : kind === 'portal_search' ? t('到官方网站查这家店', 'Find it on the official site') : t('官方查询页', 'Official search page'));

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
  const where = [fullAddress(place, health), !sheet && county && !place.where.includes(county.name) && county.name.replaceAll(' ', '\u00a0')].filter(Boolean).join(', ');
  const maps = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${place.name} ${fullAddress(place, health).replace('\u00a0', ' ')}`)}`;
  // 链接和来源说明：电脑上在记录前面，手机上放到最后
  const about = (
    <>
      <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-[13px]">
        <Out href={maps}><IconMapPin size={16} />Google Maps</Out>
        {(health?.source_links ?? []).filter((s) => s.kind !== 'official_pdf').map((s) => <Out key={s.url} href={s.url}><IconExternalLink size={16} />{linkText(s.kind)}</Out>)}
        {(!id || error) && <Out href={place.link}><IconExternalLink size={16} />{t('官方查询页', 'Official search page')}</Out>}
      </div>
      <div className="mt-4 space-y-2 text-[13px] text-muted empty:hidden">
        {official && official !== place.name && <p>{t('官方登记名：', 'Registered as: ')}{official}{health.restaurant?.address && `${t('，', ', ')}${health.restaurant.address}`}</p>}
        {!sheet && place.warning && id && <p>{place.warning}</p>}
        {county && <p>{serverText(county.note)}</p>}
      </div>
    </>
  );
  return (
    <article aria-label={place.name} className="flex min-h-0 flex-1 flex-col">
      <header className={clsx('flex items-start gap-2 px-4', sheet ? 'pb-2' : 'pt-4 pb-3')}>
        {sheet && <IconButton ref={close} label={t('返回列表', 'Back to list')} onClick={(e) => onClose(e.detail === 0)} className="-mt-1 -ml-2"><IconArrowLeft size={20} /></IconButton>}
        <div className="min-w-0 flex-1">
          <h2 className={clsx('text-xl leading-snug font-bold text-balance', !sheet && 'pt-1')}>{place.name}</h2>
          <p className="mt-0.5 text-[13px] text-muted">{where}{place.approx && t(' · 位置按地址估算', ' · Location estimated from the address')}</p>
        </div>
        {!sheet && <IconButton ref={close} label={t('关闭', 'Close')} onClick={(e) => onClose(e.detail === 0)} className="-mr-2"><IconX size={20} /></IconButton>}
      </header>
      <div className="scroller min-h-0 flex-1 px-4 pb-6">
        {!id && place.candidates.length ? <Candidates place={place} onChoose={onChoose} />
          : !id ? <p>{place.summary}</p>
          : error ? <div className="space-y-3"><p>{t('检查记录没有读到：', 'Inspections could not be loaded: ')}{error}</p><Button onClick={() => setAttempt(attempt + 1)}>{t('重试', 'Retry')}</Button></div>
            : !health ? <div aria-label={t('正在读取检查记录', 'Loading inspections')} className="space-y-4"><div className={clsx('skeleton', sheet ? 'h-10' : 'h-32')} /><div className="skeleton h-5 w-2/3" /><div className="skeleton h-5" /><div className="skeleton h-5 w-5/6" /></div>
              : list[0] ? (sheet ? <Strip i={list[0]} /> : <Placard i={list[0]} />)
                : <div className="space-y-3"><p>{health.message ? t('官方来源暂时没有返回检查记录，请到官方页面核对。', 'The official source returned no inspections. Please check the official page.') : t('没有检查记录。', 'No inspections on record.')}</p>{health.message && <Button onClick={() => setAttempt(attempt + 1)}>{t('重试', 'Retry')}</Button>}</div>}

        {list.length > 1 && (
          <ol aria-label={t('历次结果，从新到旧', 'Results, newest first')} className={clsx('-mx-0.5 flex gap-2 overflow-x-auto p-0.5 pb-1', sheet ? 'mt-2' : 'mt-3')}>
            {list.map((i) => (
              <li key={i.inspection_id} className="min-w-16 flex-1">
                <button type="button" onClick={() => document.getElementById(`i-${i.inspection_id}`)?.scrollIntoView({ behavior: 'smooth' })} className={clsx('tone w-full rounded-lg px-1 py-1 transition-opacity hover:opacity-80', `tone-${i.result}`)}>
                  <span className="block text-[13px] font-semibold">{i.score ?? short(i.result)}</span>
                  <span className="block text-xs">{(i.date && monthYear(i.date)) ?? t('不明', 'Unknown')}</span>
                </button>
              </li>
            ))}
          </ol>
        )}

        {sheet && place.warning && id && <p className="mt-2 text-[13px] text-muted">{place.warning}</p>}
        {!sheet && about}

        {list.length > 0 && (
          <div className={sheet ? 'mt-3' : 'mt-5'}>
            <h3 className={sheet ? 'sr-only' : 'pb-3 text-base font-bold'}>{t('检查记录', 'Inspections')}</h3>
            {list.map((i) => <InspectionRow key={i.inspection_id} i={i} />)}
            <p className="border-t border-line pt-4 text-[13px] text-muted">{t('检查记录只反映当时的情况，不代表现在的状况。', 'Inspections describe that visit only, not conditions today.')}{lang() === 'zh' && '违规标题的中文是本站翻译的，以英文原文为准。'}</p>
          </div>
        )}
        {sheet && about}
      </div>
    </article>
  );
}
