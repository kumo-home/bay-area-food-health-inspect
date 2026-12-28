import { IconAlertTriangleFilled, IconArrowLeft, IconExternalLink, IconFileText, IconLoader2, IconMapPin, IconSearch, IconX } from '@tabler/icons-react';
import clsx from 'clsx';
import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { toast } from 'sonner';
import { getHealth, lastHealth } from '../lib/api';
import * as region from '#region';
import { estimateText, eventsIn, formatDate, fullAddress, isProblem, kindOf, label, points, ratedFacts, readable, short } from '../lib/places';
import { pointsBadge, pointsText, unstated } from '../lib/ratings';
import { googleMaps } from '../lib/open-in';
import { unitCount } from '../lib/groups';
import { shopTypeName, shopTypeText } from '../lib/shop-types';
import type { County, Health, Inspection, Kind, Place, ShopType, TypeBasis, Violation } from '../lib/types';
import { FlipCard, FlipHint } from './FlipCard';
import { HoldToCopy } from './HoldToCopy';
import { RatingFront, ratingNotes, ratingPaint } from './RatingCard';
import { ProblemIcons, ProblemNames } from './ProblemCloud';
import { ShareMenu } from './ShareMenu';
import { monthYear } from './Counties';
import { Asking, Button, GradeTag, IconButton, Out, Tag } from './ui';
import { eventCloud } from '../lib/events';
import { count, lang, t } from '../lib/lang';
import { REDACTED, serverText } from '../lib/server-text';
import { highlight, type SectionKind, sections } from '../lib/notes';
import { BUILT_IN, googleLink, translate } from '../lib/translate';
import { isWhole, zhTitle, zhType } from '../lib/violations';

/** Demo data is in Chinese. The email mask is added by the server and doesn't count. */
const isChinese = (text: string) => /[\u4e00-\u9fff]/.test(text.replaceAll(REDACTED, ''));

/** Only routine inspections of rated shops have a score: return visits check what was wrong before. */
const routinePoints = (i: Inspection) => (i.penalty_points != null && /^routine/i.test(i.type ?? '') && !unstated(i.result, i.penalty_points) ? i.penalty_points : null);

const big = (kind: Kind): [string, string] => ({
  closure: [t('红牌', 'Red'), t('关停', 'Closed')],
  conditional_pass: [t('黄牌', 'Yellow'), t('有条件通过', 'Conditional pass')],
  pass: [t('绿牌', 'Green'), t('通过', 'Pass')],
  unknown: [t('无牌色', 'None'), t('官方没有给出牌色结果', 'No official placard result')],
} as Record<Kind, [string, string]>)[kind];

function Estimated({ i, onCard }: { i: Inspection; onCard?: boolean }) {
  const e = i.estimate;
  if (!e) return null;
  if (e.score == null) return onCard ? null : <p className="mt-2 text-sm text-ink/85">{t('无估算分：', 'No estimate: ')}{serverText(e.reason ?? '')}</p>;
  return (
    <p className={clsx('text-sm', !onCard && 'mt-2 rounded-lg bg-sunken px-3 py-2 text-ink/85')}>
      <b>{t('估算', 'Estimate')} {estimateText(e)}</b> {t('非官方。', 'Unofficial. ')}
      {!onCard && (e.basis === 'marked' ? t('按记录里标明的严重违规，套用 Santa Clara 的扣分规则。', 'Santa Clara’s deductions applied to the major violations marked in the record.') : t('县里没标哪条严重，按违规类别和牌色推算。', 'The county does not mark major violations, so this is inferred from violation categories and placard color.'))}
    </p>
  );
}

/** Latest placard color and score */
function Score({ i, small }: { i: Inspection; small: boolean }) {
  const [color, meaning] = big(i.result);
  if (small) return (
    <>
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1"><p className="text-base leading-snug font-semibold">{label(i.result)}</p><p className="flip-quiet text-[13px]">{formatDate(i.date)}</p></div>
        {i.score != null && <p className="shrink-0 text-xl leading-none font-semibold">{i.score}<span className="ml-0.5 text-[13px] font-normal">{t('分', '/ 100')}</span></p>}
      </div>
      <Estimated i={i} onCard />
    </>
  );
  return (
    <>
      <div className="flex items-center justify-between gap-3"><p className="flip-quiet text-[13px]">{t('最近一次检查', 'Latest inspection')} · {formatDate(i.date)}</p><FlipHint>{t('看事件', 'Problems')}</FlipHint></div>
      <div className="mt-auto flex items-end justify-between gap-3">
        <div>
          <p className="text-4xl leading-none font-normal">{color}</p>
          <p className="flip-quiet mt-2.5">{meaning}</p>
        </div>
        {i.score != null && <p className="text-right text-4xl leading-none font-normal">{i.score}<span className="flip-quiet ml-1 text-sm font-normal">{t('分', '/ 100')}</span></p>}
      </div>
      <Estimated i={i} onCard />
    </>
  );
}

const found = (date: string | null) => t(`${formatDate(date)}查到`, `Found on ${formatDate(date)}`);

/** Group findings on the back of the card. Emphasize the latest findings and dim older ones. Omit
 * scores and placard colors. Use icons alone on mobile. */
function Problems({ seen, record, problem, small }: { seen: Pick<Partial<Place>, 'event' | 'passedOn' | 'old'>; record: Health['events']; problem: boolean; small: boolean }) {
  const visit = seen.event?.visits[0];
  const hint = !small && <FlipHint>{t('看评分', 'Score')}</FlipHint>;
  if (!seen.event || !visit) return (
    <>
      {!small && <div className="flex items-center justify-between gap-3"><p className="flip-quiet text-[13px]">{t('查到的问题', 'Problems found')}</p>{hint}</div>}
      <p className={small ? 'text-center text-sm' : 'mt-auto text-base font-semibold'}>{problem ? t('官方没有写明是哪类问题，请看下面的记录', 'The record does not name the problem type. See the inspections below') : region.rated ? t('公开记录里没有查到严重问题', 'No serious problems on record') : t('公开记录里没有黄/红牌', 'No yellow or red results on record')}</p>
    </>
  );
  const tags = eventCloud(seen.event, !!seen.passedOn || !!seen.old, record);
  if (small) return <ProblemIcons tags={tags} />;
  return (
    <>
      <div className="flex items-center justify-between gap-3"><p className="flip-quiet text-[13px]">{found(visit.date)} · {visit.result === 'pass' ? t('检查合格，只有较轻的问题', 'Passed, minor problems only') : seen.passedOn ? t(`${formatDate(seen.passedOn)}已通过`, `Passed on ${formatDate(seen.passedOn)}`) : seen.old ? t('之后没有合格记录', 'No pass on record since') : t('未见后续通过', 'No later pass seen')}</p>{hint}</div>
      <ProblemNames tags={tags} />
    </>
  );
}

const LINK = 'font-normal text-ink underline decoration-line decoration-2 underline-offset-4 hover:decoration-ink disabled:text-muted disabled:no-underline';

/** Official English text. The long version shows the first two lines, then expands when you click 'Full
 * text.' Label with lang so browsers and screen readers can identify it as English. */
function Clamped({ text, all = false, children }: { text: string; all?: boolean; children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const long = !all && text.length > 120;
  return (
    <div className="mt-1 text-sm leading-relaxed text-ink/85">
      <p lang={isChinese(text) ? undefined : 'en'} className={long && !open ? 'line-clamp-2' : 'whitespace-pre-line'}>{text}</p>
      <div className="flex flex-wrap gap-x-4 empty:hidden">
        {long && <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={LINK}>{open ? t('收起', 'Show less') : t('全文', 'Full text')}</button>}
        {children}
      </div>
    </div>
  );
}

const heading = (kind: SectionKind) => ({ found: '', required: t('要求', 'Required'), corrected: t('已当场改正', 'Corrected on site'), interim: t('临时办法', 'Interim fix') })[kind];

/** Note with violation: Highlight in main text color with emphasis; requirements and corrective actions
 * in gray small font following. */
function Finding({ text, children }: { text: string; children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const parts = sections(text);
  const long = parts.length > 3 || parts.some((s) => s.text.length > (s.kind === 'found' ? 200 : 110));
  const shown = open ? parts : parts.slice(0, 3);
  return (
    <div className="mt-2 space-y-2 text-sm leading-relaxed text-ink/85">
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

/** Translate free-form notes on request using the browser, with a Google Translate link as fallback. */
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
      {shown && <div className="mt-1 rounded-lg bg-sunken px-3 py-2 text-sm"><p className="whitespace-pre-line">{zh}</p><p className="mt-1 text-xs text-muted">浏览器机器翻译，可能不准</p></div>}
    </>
  );
}

function ViolationRow({ v }: { v: Violation }) {
  const zh = lang() === 'zh' ? zhTitle(v) : null;
  const original = v.description || v.code;
  return (
    <li className="py-4">
      {/* Officially states the requirement, not what's missing. So every entry clearly lists the requirement. */}
      <p className="font-semibold"><span className="mr-2">{v.critical ? <Tag kind="major" icon={<IconAlertTriangleFilled size={12} aria-hidden />}>{t('严重 · 未达标', 'Major, not met')}</Tag> : <Tag kind="unknown" icon={<span className="mark" aria-hidden><IconX size={12} /></span>}>{t('未达标', 'Not met')}</Tag>}</span>{zh ?? original ?? t('未写明', 'Not stated')}{!!v.points && <span className="ml-2 text-[13px] font-normal whitespace-nowrap text-muted">{t(`扣 ${v.points} 分`, `${v.points} points`)}</span>}</p>
      {zh && !isWhole(zh) && original && <Clamped text={original} />}
      {v.comment && <Note text={v.comment} />}
    </li>
  );
}

/** Some counties have all-caps inspection types (e.g., ROUTINE INSPECTION); change to sentence case
 * (e.g., Routine Inspection) */
const sentence = (s: string) => (/\p{Ll}/u.test(s) ? s : s.charAt(0) + s.slice(1).toLowerCase());

const inspectionType = (type: string) => lang() === 'zh' ? zhType(type) : sentence(type);

function goToInspection(id: string) {
  const row = document.getElementById(id);
  row?.focus({ preventScroll: true });
  row?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
}

function InspectionRow({ i, id, raw }: { i: Inspection; id: string; raw: boolean }) {
  const taken = routinePoints(i);
  const list = i.violations && [...i.violations].sort((a, b) => Number(!!b.critical) - Number(!!a.critical));
  return (
    <section id={id} tabIndex={-1} aria-labelledby={id + '-heading'} className="scroll-mt-4 border-t border-line py-4">
      <h3 id={id + '-heading'} className="flex flex-wrap items-center gap-2 font-semibold">
        <span>{formatDate(i.date)}</span>
        <GradeTag kind={kindOf(i)}>{label(kindOf(i))}</GradeTag>
        {i.score != null && <span>{points(i.score)}</span>}
        {taken !== null && <span>{pointsText(taken, raw)}</span>}
      </h3>
      {i.type && <p className="mt-1 text-sm text-muted">{inspectionType(i.type)}</p>}
      <Estimated i={i} />
      {!list ? <p className="mt-2 text-muted">{t('违规明细暂时读不到。', 'Violation details are not available right now.')}</p>
        : list.length ? <><h4 className="mt-3 font-semibold">{t(`${list.length} 项要求未达标`, `${count(list.length, 'requirement')} not met`)}</h4><ul className="divide-y divide-line">{list.map((v, n) => <ViolationRow key={n} v={v} />)}</ul></>
          : region.rated && unstated(i.result, i.penalty_points) ? <p className="mt-2">{t('原因未公开。县里没有列出违规，也没有扣分，不代表没有问题。', 'Reason not published. The county lists no violations and no points, which does not mean nothing was wrong.')}</p>
            : <p className="mt-2 text-muted">{t('没有列出违规。', 'No violations listed.')}</p>}
      {i.comment && <details className="mt-3 text-sm"><summary className="cursor-pointer text-ink/85 hover:text-ink">{t('检查员备注', 'Inspector’s notes')}</summary><Note text={i.comment} all /></details>}
      <Out href={i.report_url} className="mt-3 text-[13px]"><IconFileText size={16} />{t('官方报告 PDF', 'Official report (PDF)')}</Out>
    </section>
  );
}

/** Don't assume for the user: list registered stores, let user select */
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

/** Stores not yet inspected can be checked individually. After inspection, update details, list, and
 * map together. */
function AskOne({ place, slow, busy, onAsk }: { place: Place; /** County website is slow to respond */ slow: boolean; busy: boolean; onAsk(): Promise<void> }) {
  const ask = () => { onAsk().catch((e: Error) => toast.error(`${t('没有读到：', 'Could not load: ')}${e.message}`)); };
  return (
    <div className="space-y-3">
      <p>{place.summary}</p>
      <Button primary className="w-full" disabled={busy} onClick={ask}>
        {busy ? <IconLoader2 size={16} aria-hidden className="animate-spin" /> : <IconSearch size={16} />}
        {busy ? t('正在向县里查…', 'Checking with the county…') : place.ask === 'again' ? t('再查一次', 'Try again') : t('查这家店的卫生检查', 'Check this place')}
      </Button>
      <p role="status" className="text-[13px] text-muted">{busy && slow ? t('这个县的网站比较慢，可能要等十几秒。', 'This county’s site is slow. It may take 10 to 20 seconds.') : t('会把店名、城市和街道地址发给县里的官方网站。', 'The name, city and street address are sent to the county’s official site.')}</p>
    </div>
  );
}

/** When to check with official: today's entry listed as 'today', earlier entries listed by date */
function askedAt(iso: string | null | undefined): string {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return '';
  const zh = lang() === 'zh';
  const time = d.toLocaleTimeString(zh ? 'zh-CN' : 'en-US', { hour: 'numeric', minute: '2-digit' });
  if (d.toDateString() === new Date().toDateString()) return zh ? `今天 ${time} ` : `today at ${time}`;
  return zh ? `${d.getMonth() + 1}月${d.getDate()}日 ${time} ` : `on ${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} at ${time}`;
}

const linkText = (kind: string) => (kind === 'facility_page' ? t('官方门店页（全部检查）', 'Official page (all inspections)') : kind === 'facility_map' ? t('县里的检查地图（点店旁的 HISTORY）', 'County inspection map (click HISTORY)') : kind === 'records_table' ? t('官方检查明细表', 'Official table of inspections') : kind === 'portal_search' ? t('到官方网站查这家店', 'Find it on the official site') : t('官方查询页', 'Official search page'));

export function Detail({ place, county, estimates, raw, type, sheet, events, onFlip, onClose, onChoose, asking, onAsk, onBack }: { place: Place; county: County | undefined; estimates: boolean; /** Show the county's penalty points instead of our score */ raw: boolean; /** Rated regions: the sort of place and where that comes from */ type?: [ShopType, TypeBasis]; sheet: boolean; /** Is it now the event view? */ events: boolean; /** Flipped the big card, whole page updates view */ onFlip(events: boolean): void; onClose(byKey: boolean): void; onChoose(id: string): Promise<void>; /** Checking this restaurant individually */ asking: boolean; onAsk(): Promise<void>; /** One permit of a larger place: back to its list */ onBack?(): void }) {
  const [health, setHealth] = useState<Health | null>(() => (place.id ? lastHealth(place.id) : null));
  /** Requesting new data from official source; showing last seen until available. */
  const [updating, setUpdating] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const close = useRef<HTMLButtonElement>(null);
  const prefix = useId();
  const { id } = place;
  const name = onBack ? place.unit! : place.name;

  useEffect(() => {
    let live = true;
    const old = id ? lastHealth(id) : null;
    setHealth(old);
    setError('');
    setUpdating(!!old);
    if (id) {
      getHealth(id).then((h) => {
        if (!live) return;
        setUpdating(false);
        // Official hasn't provided one yet, so we're keeping last week's and noting the date.
        setHealth(old && h.status !== 'ok' ? { ...old, stale: true } : h);
      }, (e: Error) => {
        if (!live) return;
        setUpdating(false);
        if (old) setHealth({ ...old, stale: true });
        else setError(e.message);
      });
    }
    return () => { live = false; };
  }, [id, attempt]);

  // When opening a link directly, before user interacts with the page, the mobile back button gets a
  // black highlight.
  useEffect(() => { if (navigator.userActivation?.hasBeenActive !== false) close.current?.focus({ preventScroll: true }); }, [place.key]);

  const list = (health?.inspections ?? []).map((i) => (estimates ? i : { ...i, estimate: null }));
  const official = health?.restaurant?.name;
  const address = health?.restaurant?.address?.trim();
  const sameAddress = !address || (place.where.toLowerCase() + ',').startsWith(address.toLowerCase() + ',');
  const showRegistration = official && (!sameAddress || official.trim().toLowerCase() !== place.name.trim().toLowerCase());
  const [first, second] = list;
  // Build both card views from the full history. Fall back to the filtered list only if the history
  // lacks event types.
  const all = health ? eventsIn(health) : {};
  const seen = all.event ? all : place;
  const unclear = !!second && first!.date === second.date && first!.result !== second.result;
  const facts = region.rated && health ? ratedFacts(health) : null;
  const asked = askedAt(health?.fetched_at);
  const where = [fullAddress(place, health), !sheet && county && !place.where.includes(county.name) && county.name.replaceAll(' ', '\u00a0')].filter(Boolean).join(', ');
  const plainAddress = fullAddress(place, health).replaceAll('\u00a0', ' ');
  // Link and source notes: on computer, before record; on mobile, at the end
  const about = (
    <>
      <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-[13px]">
        <Out href={googleMaps(place.name, plainAddress)}><IconMapPin size={16} />Google Maps</Out>
        {(health?.source_links ?? []).filter((s) => s.kind !== 'official_pdf').map((s) => <Out key={s.url} href={s.url}><IconExternalLink size={16} />{linkText(s.kind)}</Out>)}
        {region.closures && <Out href={region.closures}><IconExternalLink size={16} />{t('县里的关门名单', 'The county’s list of closures')}</Out>}
        {(!id || error) && <Out href={place.link || county?.portal}><IconExternalLink size={16} />{t('官方查询页', 'Official search page')}</Out>}
      </div>
      <div className="mt-4 space-y-2 text-sm text-ink/85 empty:hidden">
        {showRegistration && <p>{t('官方登记名：', 'Registered as: ')}{official}{address && `${t('，', ', ')}${address}`}</p>}
        {!sheet && place.warning && id && <p>{place.warning}</p>}
        {type && <p>{t('店铺类型：', 'Type of place: ')}{shopTypeName(type[0])}</p>}
        {region.rated ? (
          <details>
            <summary className="cursor-pointer hover:text-ink">{type ? t('类型、评级和分数说明', 'About the type, rating and score') : t('评级和分数说明', 'About the rating and score')}</summary>
            <ul className="mt-2 space-y-1.5 text-[13px]">{[...(type ? [shopTypeText(type)] : []), ...ratingNotes(raw)].map((x) => <li key={x}>{x}</li>)}</ul>
          </details>
        ) : county && <p>{serverText(county.note)}</p>}
        {id && asked && !health?.stale && <p className="text-muted">{updating ? t('正在向官方核对最新记录…', 'Checking the official source for updates…') : t(`${asked}向官方查到的记录`, `Checked with the official source ${asked}`)}</p>}
      </div>
    </>
  );
  return (
    <article aria-label={name} className="flex min-h-0 flex-1 flex-col">
      <header className={clsx('flex items-start gap-2 px-4', !sheet && 'pt-4')}>
        {sheet && <IconButton ref={close} label={onBack ? t(`返回${place.group!.name}`, `Back to ${place.group!.name}`) : t('返回列表', 'Back to list')} onClick={(e) => (onBack ? onBack() : onClose(e.detail === 0))} className="-mt-1 -ml-2"><IconArrowLeft size={20} /></IconButton>}
        <div className="min-w-0 flex-1">
          {onBack && <button type="button" onClick={onBack} className="-mt-1 flex min-h-8 max-w-full items-center gap-1 text-[13px] text-muted hover:text-ink">{!sheet && <IconArrowLeft size={16} aria-hidden className="shrink-0" />}<span className="truncate">{place.group!.name} · {unitCount(place.group!)}</span></button>}
          <h2 className={clsx('text-xl leading-snug font-bold text-balance', !sheet && !onBack && 'pt-1')}>{sheet ? <HoldToCopy text={name} label={t('复制店名', 'Copy name')} done={t('店名已复制', 'Name copied')}>{name}</HoldToCopy> : name}</h2>
          <p className="mt-1 text-sm text-ink/85">{sheet ? <HoldToCopy text={plainAddress} label={t('复制地址', 'Copy address')} done={t('地址已复制', 'Address copied')}>{where}</HoldToCopy> : where}{place.approx && t(' · 位置按地址估算', ' · Location estimated from the address')}</p>
        </div>
        {sheet && <ShareMenu place={place} address={plainAddress} />}
        {!sheet && <IconButton ref={close} label={t('关闭', 'Close')} onClick={(e) => onClose(e.detail === 0)} className="-mr-2"><IconX size={20} /></IconButton>}
      </header>
      {/* Leave the empty space inside the scroll area so the top corner isn't cut off when the card flips. */}
      <div className={clsx('scroller min-h-0 flex-1 px-4 pb-6', sheet ? 'pt-2' : 'pt-3')}>
        {health?.stale && <p role="status" className="mb-3 rounded-lg bg-sunken px-3 py-2 text-[13px]">{t(`官方网站现在连不上，这是${asked ? `${asked}` : '之前'}查到的记录，可能不是最新的。`, `The official site is not responding. These records were fetched ${asked || 'earlier'} and may be out of date.`)}</p>}
        {!id && place.candidates.length ? <Candidates place={place} onChoose={onChoose} />
          : !id && place.ask ? <AskOne place={place} slow={county?.id === 'contra_costa'} busy={asking} onAsk={onAsk} />
          : !id ? <p>{place.summary}</p>
          : error ? <div className="space-y-3"><p>{t('检查记录没有读到：', 'Inspections could not be loaded: ')}{error}</p><Button onClick={() => setAttempt(attempt + 1)}>{t('重试', 'Retry')}</Button></div>
            : !health ? <Asking key={attempt} className="py-2" />
              : list[0] ? <FlipCard kind={list[0].result} paint={facts ? ratingPaint(facts) : undefined} back={events} small={sheet} onFlip={onFlip}
                  label={events ? t('翻面，看评分', 'Flip to the score') : t('翻面，看查到的问题', 'Flip to the problems found')}
                  front={facts ? <RatingFront facts={facts} raw={raw} small={sheet} /> : <Score i={list[0]} small={sheet} />} reverse={<Problems seen={seen} record={health.events} problem={list.some(isProblem)} small={sheet} />} />
                : <div className="space-y-3"><p>{health.status === 'source_unavailable' ? t('官方网站太慢或连不上，没有读到检查记录。', 'The official site is slow or not responding, so the inspections could not be loaded.') : health.message ? t('官方来源暂时没有返回检查记录，请到官方页面核对。', 'The official source returned no inspections. Please check the official page.') : t('没有检查记录。', 'No inspections on record.')}</p>{health.message && <Button onClick={() => setAttempt(attempt + 1)}>{t('重试', 'Retry')}</Button>}</div>}

        {list.length > 1 && (
          <ol aria-label={t('历次结果，从新到旧', 'Results, newest first')} className={clsx('-mx-0.5 flex gap-2 overflow-x-auto p-0.5 pb-1', sheet ? 'mt-2' : 'mt-3')}>
            {list.map((i, n) => (
              <li key={i.inspection_id} className="min-w-max flex-1">
                <button type="button" aria-controls={prefix + n}
                  aria-label={[formatDate(i.date), i.type && inspectionType(i.type), label(kindOf(i)), i.score != null && points(i.score), routinePoints(i) !== null && pointsText(routinePoints(i)!, raw)].filter(Boolean).join(' · ')}
                  onClick={() => goToInspection(prefix + n)} className={clsx('tone w-full rounded-lg px-1 py-1.5 transition-opacity hover:opacity-80', `tone-${kindOf(i)}`)}>
                  <span className="block text-[13px] font-semibold">{short(i.result)}{i.score != null && t(` ${i.score} 分`, ` ${i.score}/100`)}{routinePoints(i) !== null && ` ${pointsBadge(routinePoints(i)!, raw)}`}</span>
                  <span className="block text-[13px]">{i.date ? monthYear(i.date) : t('不明', 'Unknown')}</span>
                </button>
              </li>
            ))}
          </ol>
        )}

        {unclear && <p className="mt-2 text-[13px] text-muted">{t('最近一天有几条结果不同的记录，官方没有写明先后。', 'The latest day has several records with different results. The official data does not say which came first.')}</p>}
        {sheet && place.warning && id && <p className="mt-2 text-[13px] text-muted">{place.warning}</p>}
        {!sheet && about}

        {list.length > 0 && (
          <div className={sheet ? 'mt-3' : 'mt-5'}>
            <h3 className={sheet ? 'sr-only' : 'pb-3 text-base font-bold'}>{t('检查记录', 'Inspections')}</h3>
            {list.map((i, n) => <InspectionRow key={i.inspection_id} id={prefix + n} i={i} raw={raw} />)}
            <p className="border-t border-line pt-4 text-[13px] text-muted">{t('检查记录只反映当时的情况，不代表现在的状况。', 'Inspections describe that visit only, not conditions today.')}{lang() === 'zh' && '违规标题的中文是本站翻译的，不是官方译文。在设置里切换到英文可以看原文。'}</p>
          </div>
        )}
        {sheet && about}
      </div>
    </article>
  );
}
