import { IconCheck, IconChevronDown, IconPackage, IconPlus, IconSearch, IconX } from '@tabler/icons-react';
import clsx from 'clsx';
import { useEffect, useRef, useState } from 'react';
import { count, lang, t } from '../lib/lang';
import { type Chosen, shopKey } from '../lib/match';
import { formatDate, readable } from '../lib/places';
import { dayOf, type Stay } from '../lib/timeline';
import { type Match, metersText, type Span } from '../lib/use-match';
import { MonthRange, spanName } from './MonthRange';
import { Button, Count, IconButton } from './ui';

// 中文格式里星期和时间连在一起（周五08:12），补一个空格
const clock = (ms: number) => new Intl.DateTimeFormat(lang() === 'zh' ? 'zh-CN' : 'en-US', { timeZone: 'America/Los_Angeles', weekday: 'short', hour: 'numeric', minute: '2-digit' }).format(ms).replace(/(周.)(?=\d)/, '$1 ');
const link = 'underline underline-offset-4 hover:text-ink';

/** 招牌名来自地图数据；登记很久没有新检查的，多半已经关了或换了 */
function hint(s: Chosen): string {
  if (s.sign === 2 || s.sign === 4) return t('登记名可能不同', 'may be registered under another name');
  if (s.sign === 3) return t('县里可能没有登记', 'may not be in county records');
  const year = Number(s.last.slice(0, 4));
  return year && year < new Date().getFullYear() - 2 ? t(`${year} 年后没有新检查`, `no inspections since ${year}`) : '';
}

/** 一个停留过的地点，或收藏的一家店：一行时间或店名，下面是可能的店，点一下就放进盒子 */
function Stop({ stay, m, onHover }: { stay: Stay; m: Match; onHover(key: string | null): void }) {
  const chosen = m.choices[stay.id];
  const wide = m.opened === stay.id;
  const folded = !!chosen?.length && m.editing !== stay.id;
  const row = useRef<HTMLLIElement>(null);
  const was = useRef(folded);
  // 选完收成一行：键盘焦点留在这一行，从很长的列表里选的也不会滚丢
  useEffect(() => {
    if (folded && !was.current) {
      if (document.activeElement === document.body) row.current?.querySelector('button')?.focus({ preventScroll: true });
      row.current?.scrollIntoView({ block: 'nearest' });
    }
    was.current = folded;
  }, [folded]);
  const options = m.optionsOf(stay);
  const when = m.when(stay);
  /** 这一行说的是哪里：收藏的店写店名，时间线没有店名，写去的时间 */
  const label = stay.saved ?? `${formatDate(dayOf(when))} ${clock(when)}`;
  if (chosen && !chosen.length) {
    return (
      <li className="flex min-h-10 items-center justify-between gap-3 border-b border-line px-4 text-[13px] text-muted">
        <span className="truncate">{label} · {t('已忽略', 'Ignored')}</span>
        <button type="button" className={`min-h-9 shrink-0 ${link}`} onClick={() => m.undo(stay.id)}>{t('撤销', 'Undo')}</button>
      </li>
    );
  }
  if (folded) {
    return (
      <li ref={row} className="border-b border-line">
        <button type="button" aria-expanded={false} className="flex min-h-10 w-full items-center gap-2 px-4 text-left hover:bg-sunken" onClick={() => m.edit(stay.id)}>
          <IconCheck size={16} className="shrink-0" />
          <span className="min-w-0 flex-1 truncate"><b className="font-semibold">{chosen.map((s) => readable(s.name)).join(t('、', ', '))}</b> <span className="text-[13px] text-muted">{m.saved ? chosen.map((s) => readable(s.city)).join(t('、', ', ')) : label}</span></span>
          <span className="shrink-0 text-[13px] text-muted underline underline-offset-4">{t('修改', 'Edit')}</span>
        </button>
      </li>
    );
  }
  const here = m.focus === stay.id;
  const city = m.saved ? '' : readable(options.find((o) => o.meters < 1000)?.shop.city ?? '');
  // 收藏的店要靠地址分辨是哪个分店，不展开也写
  const detailed = wide || m.saved;
  const hover = (key: string) => (here ? { onPointerEnter: (e: React.PointerEvent) => { if (e.pointerType === 'mouse') onHover(key); }, onPointerLeave: () => onHover(null) } : {});
  return (
    <li ref={row} className={clsx('border-b border-line px-4 py-2', here && 'bg-sunken/60')}>
      <div className="flex items-center justify-between gap-3 text-[13px]">
        <button type="button" className="min-h-8 min-w-0 flex-1 truncate text-left text-muted" title={t('在地图上看这里', 'Show on the map')} onClick={() => m.look(stay.id)}>
          <b className="font-semibold text-ink">{label}</b>{city && ` · ${city}`}{stay.visits > 1 && t(` · 去过 ${stay.visits} 次`, ` · ${count(stay.visits, 'visit')}`)}
        </button>
        {!chosen && <button type="button" className="min-h-8 shrink-0 text-muted hover:text-ink" onClick={() => m.ignore(stay.id)}>{t('忽略', 'Ignore')}</button>}
        {!!chosen?.length && <button type="button" className="min-h-8 shrink-0 text-muted hover:text-ink" onClick={() => m.edit(null)}>{t('选好了', 'Done')}</button>}
      </div>
      {wide && (
        <label className="mt-1 flex h-9 items-center gap-2 rounded-lg border border-line bg-surface px-3 text-muted focus-within:outline-2 focus-within:outline-ink">
          <IconSearch size={16} className="shrink-0" />
          <input value={m.text} onChange={(e) => m.setText(e.target.value)} placeholder={t('不在下面？按店名找', 'Not listed? Search by name')} aria-label={t('按店名找', 'Search by name')} className="min-w-0 flex-1 bg-transparent text-ink outline-none! placeholder:text-muted max-md:text-base" />
          {m.text && <button type="button" aria-label={t('清除', 'Clear')} onClick={() => m.setText('')} className="-mr-1 p-1 hover:text-ink"><IconX size={16} /></button>}
        </label>
      )}
      {wide && !options.length && <p className="py-3 text-[13px] text-muted">{m.text ? t('没有找到这个店名。', 'No place with this name was found.') : m.saved ? t('登记的可能是公司名，可以换个名字找。', 'It may be registered under a company name. Try another name.') : t('200 米内没有登记的餐饮店。', 'No registered food places within 650 ft.')}</p>}
      <div className="mt-1 flex flex-wrap gap-1.5 pb-1">
        {options.map(({ shop, meters }, i) => {
          const key = shopKey(shop);
          const on = !!chosen?.some((s) => shopKey(s) === key);
          const about = (m.saved ? [[readable(shop.address), readable(shop.city)].filter(Boolean).join(', '), hint(shop)] : [metersText(meters), readable(shop.address), hint(shop)]).filter(Boolean).join(' · ');
          return (
            <button
              key={key} type="button" aria-pressed={on} title={about} {...hover(key)}
              // 收起后下面的会移上来，连点的第二下不能选到别的店
              onClick={(e) => { if (e.detail > 1) return; onHover(null); m.toggle(stay.id, shop); }}
              className={clsx('flex min-h-8 max-w-full items-center gap-1.5 rounded-lg border px-2 py-1 text-left font-semibold transition-colors max-md:min-h-10', detailed && 'w-full', on ? 'border-ink bg-ink text-surface' : 'border-line bg-surface hover:border-ink')}
            >
              <span aria-hidden className={clsx('flex w-4 shrink-0 justify-center text-[13px] font-normal', !on && 'text-muted')}>{on ? <IconCheck size={16} /> : here ? i + 1 : <IconPlus size={16} />}</span>
              <span className="min-w-0">
                <span className="block truncate">{readable(shop.name)}</span>
                {detailed && <span className={clsx('block text-[13px] font-normal', !on && 'text-muted')}>{about}</span>}
              </span>
            </button>
          );
        })}
        <button type="button" aria-expanded={wide} className={`min-h-8 px-1 text-[13px] text-muted max-md:min-h-10 ${link}`} onClick={() => m.expand(stay.id)}>
          {wide ? t('收起', 'Show less') : m.more(stay) > 0 ? t(`还有 ${m.more(stay)} 家`, `${m.more(stay)} more`) : t('按店名找', 'Search by name')}
        </button>
      </div>
    </li>
  );
}

/** 列出一段时间里去过的地点，点店名就放进盒子。不用逐个确认，随时可以停 */
export function Matcher({ match: m, phone, onHover }: { match: Match; phone: boolean; onHover(key: string | null): void }) {
  const list = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const lid = useRef<HTMLSpanElement>(null);
  const [boxOpen, setBoxOpen] = useState(false);
  const full = m.box.length;
  const before = useRef(full);
  useEffect(() => title.current?.focus({ preventScroll: true }), [m.round]);
  useEffect(() => { list.current?.scrollTo(0, 0); }, [m.queue]);
  useEffect(() => onHover(null), [m.focus]);
  // 放进一家，盒子跳一下
  useEffect(() => {
    if (full > before.current && !matchMedia('(prefers-reduced-motion: reduce)').matches) lid.current?.animate([{}, { transform: 'translateY(-4px) scale(1.15)' }, {}], { duration: 280, easing: 'ease-in-out' });
    before.current = full;
    if (!full) setBoxOpen(false);
  }, [full]);
  if (!m.round) return null;

  const { likely, rest } = m.queue;
  const { months } = m;
  const end = months.length;
  const presets = ([[t('近 3 个月', '3 months'), 3], [t('近 1 年', '1 year'), 12], [t('全部', 'All'), end]] as const).filter(([, n], i, all) => n < end || i === all.length - 1);
  const left = [...likely, ...rest].filter((s) => !m.choices[s.id]).length;
  const heading = m.saved
    ? m.round === 'todo' ? t('点一下是哪一家', 'Tap the right place') : m.round === 'done' ? t('已对上和已忽略的店', 'Matched and ignored places') : t('没找到登记的店', 'Places not found')
    : m.round === 'todo' ? t('点一下你去过的店', 'Tap the places you visited') : m.round === 'done' ? t('已确认和已忽略的地点', 'Confirmed and ignored stops') : t('附近没有店的地点', 'Stops with nothing nearby');
  return (
    <section aria-label={t('确认去过的店', 'Confirm places you visited')} className="flex min-h-0 flex-1 flex-col" style={phone ? { paddingBottom: 'var(--below)' } : undefined}>
      <header className="border-b border-line px-4 pb-2">
        <div className="flex items-center gap-1">
          <h2 ref={title} tabIndex={-1} className="min-w-0 flex-1 text-base font-bold outline-none">{heading}</h2>
          <IconButton label={t('先到这里，回到列表', 'Stop here, back to list')} onClick={m.close} className="-mr-2"><IconX size={20} /></IconButton>
        </div>
        {m.saved && m.round === 'todo' && <p role="status" className="text-[13px] text-muted">{!left ? t('都选好了。', 'All done.') : t(`还有 ${left} 家。同名的有好几家，或登记的名字不完全一样。`, `${left} left. These have several branches or a slightly different registered name.`)}</p>}
        {m.saved && m.round === 'none' && <p className="text-[13px] text-muted">{t('可能登记的是公司名，或者那个城市的检查不在公开数据里（例如 Berkeley）。可以按店名再找。', 'They may be registered under a company name, or the city’s inspections may not be in the public data (Berkeley, for example). You can search by name.')}</p>}
        {m.round === 'todo' && end > 1 && (
          <>
            <MonthRange months={months} bars={m.bars} value={m.range} onChange={m.pickSpan} />
            <div className="mt-1 flex flex-wrap items-center justify-between gap-x-1 text-[13px]">
              <p role="status" className="text-muted"><b className="font-semibold text-ink">{spanName(months, m.range)}</b>{t(` · 还有 ${left} 个`, ` · ${left} left`)}</p>
              <div className="flex gap-1">
                {presets.map(([name, n]) => {
                  const to: Span = [Math.max(0, end - n), end];
                  const on = to[0] === m.range[0] && to[1] === m.range[1];
                  return <button key={name} type="button" aria-pressed={on} className={clsx('h-7 rounded-md px-1.5 transition-colors max-md:h-9', on ? 'bg-sunken font-semibold' : 'text-muted hover:text-ink')} onClick={() => m.pickSpan(to)}>{name}</button>;
                })}
              </div>
            </div>
          </>
        )}
      </header>
      <div ref={list} className="scroller min-h-0 flex-1">
        <ul>{likely.map((s) => <Stop key={s.id} stay={s} m={m} onHover={onHover} />)}</ul>
        {!likely.length && !rest.length && <p className="px-6 py-8 text-center text-balance text-muted">{m.saved ? t('没有要选的了。', 'Nothing left to pick.') : t('这段时间没有要确认的地点，换一段时间看看。', 'Nothing to confirm in this period. Try another one.')}</p>}
        {rest.length > 0 && !m.showRest && <button type="button" className={`min-h-12 w-full px-4 text-[13px] text-muted ${link}`} onClick={m.openRest}>{m.saved ? t(`再看 ${rest.length} 家没有同名登记的，只列出同一位置的店`, `Show ${rest.length} with no matching name, listed by location only`) : t(`再看 ${rest.length} 个不太像餐厅的地点（超市、学校等）`, `Show ${rest.length} less likely stops (groceries, schools, …)`)}</button>}
        {m.showRest && <ul>{rest.map((s) => <Stop key={s.id} stay={s} m={m} onHover={onHover} />)}</ul>}
      </div>
      {boxOpen && (
        <ul id="picked-box" className="scroller max-h-[45%] shrink-0 border-t border-line">
          {m.box.map((b) => (
            <li key={shopKey(b.shop)} className="flex items-center gap-2 border-b border-line py-1 pr-2 pl-4">
              <span className="min-w-0 flex-1 truncate"><b className="font-semibold">{readable(b.shop.name)}</b> <span className="text-[13px] text-muted">{readable(b.shop.city)}</span></span>
              <IconButton label={t(`拿出 ${readable(b.shop.name)}`, `Remove ${readable(b.shop.name)}`)} onClick={() => m.remove(b)}><IconX size={16} /></IconButton>
            </li>
          ))}
        </ul>
      )}
      <footer className="flex items-center gap-2 border-t border-line px-4 py-3">
        <button type="button" disabled={!full} aria-expanded={boxOpen} aria-controls="picked-box" className="flex min-h-10 min-w-0 flex-1 items-center gap-2 text-left" onClick={() => setBoxOpen(!boxOpen)}>
          <span ref={lid} className="shrink-0"><IconPackage size={20} /></span>
          <span className="min-w-0 flex-1 leading-tight" role="status">
            <span className="block font-semibold">{full ? <>{t('盒子里 ', '')}<Count value={full} />{t(' 家', full === 1 ? ' place in the box' : ' places in the box')}</> : t('盒子还是空的', 'The box is empty')}</span>
            {m.added && <span className="block truncate text-[13px] text-muted">{t('刚放进 ', 'Added ')}{m.added}</span>}
          </span>
          {full > 0 && <IconChevronDown size={16} className={clsx('shrink-0 text-muted transition-transform', !boxOpen && 'rotate-180')} />}
        </button>
        <Button primary className="shrink-0" onClick={m.close}>{full ? t(`先用这 ${full} 家`, `Use these ${full}`) : t('先到这里', 'Stop here')}</Button>
      </footer>
    </section>
  );
}
