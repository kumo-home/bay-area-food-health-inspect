import { measureElement, useVirtualizer, type Virtualizer } from '@tanstack/react-virtual';
import clsx from 'clsx';
import { type KeyboardEvent, memo, type ReactNode, useEffect, useRef } from 'react';
import { getHealth } from '../lib/api';
import { formatDate } from '../lib/places';
import { pieces } from '../lib/search';
import { listedType } from '../lib/shop-types';
import type { Place } from '../lib/types';
import { groupLine, matchLine } from '../lib/groups';
import { PlaceMark, PlaceTag, Summary, Tag } from './ui';
import { t } from '../lib/lang';

interface Props {
  places: Place[];
  query: string;
  near: boolean;
  selected: string | null;
  /** Scroll selected row to top. When drawer is collapsed on mobile, only show top 1-2 rows. */
  lift: boolean;
  /** Sort by what, then reset to top when changed */
  order: string;
  empty: ReactNode;
  onSelect(key: string): void;
  onHover(key: string | null): void;
}

const ROW = 84;
/** On phones the list is hidden while details are open, and hidden rows measure 0. Taking that as their size
 * would pull in more and more rows, up to every shop on the list, so keep the size known before. */
const measure = (el: HTMLElement, entry: ResizeObserverEntry | undefined, list: Virtualizer<HTMLDivElement, HTMLElement>) =>
  (el.offsetHeight ? measureElement(el, entry, list) : list.measurementsCache[list.indexFromElement(el)]?.size ?? ROW);

export const PlaceList = memo(function PlaceList({ places, query, near, selected, lift, order, empty, onSelect, onHover }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const timer = useRef(0);
  const rows = useVirtualizer<HTMLDivElement, HTMLElement>({ count: places.length, getScrollElement: () => box.current, estimateSize: () => ROW, measureElement: measure, overscan: 8, getItemKey: (i) => places[i]!.key });

  useEffect(() => () => clearTimeout(timer.current), [places]);

  useEffect(() => {
    const i = places.findIndex((p) => p.key === selected);
    if (i >= 0) rows.scrollToIndex(i, { align: lift ? 'start' : 'auto' });
    // Scroll only when selected store changes; don't scroll when data refreshes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected]);

  const ordered = useRef(order);
  useEffect(() => {
    if (ordered.current === order) return;
    ordered.current = order;
    rows.scrollToOffset(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order]);

  const show = (t: string) => (query ? pieces(t, query, near).map((x, i) => (x.hit ? <mark key={i}>{x.text}</mark> : x.text)) : t);
  const enter = (p: Place) => {
    onHover(p.key);
    clearTimeout(timer.current);
    // Pause before prefetching; skip the ones that don't request
    if (p.id) timer.current = window.setTimeout(() => void getHealth(p.id!).catch(() => {}), 160);
  };
  const leave = () => {
    clearTimeout(timer.current);
    onHover(null);
  };
  const move = (e: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    const at = Number((e.target as HTMLElement).dataset.index);
    if (!step || Number.isNaN(at)) return;
    e.preventDefault();
    const next = Math.min(places.length - 1, Math.max(0, at + step));
    rows.scrollToIndex(next);
    requestAnimationFrame(() => box.current?.querySelector<HTMLElement>(`button[data-index="${next}"]`)?.focus());
  };

  return (
    <div ref={box} className="scroller min-h-0 flex-1 border-t border-line" onKeyDown={move}>
      {!places.length && <div className="px-6 py-10 text-center text-balance text-muted">{empty}</div>}
      <ul className="relative" style={{ height: rows.getTotalSize() }}>
        {rows.getVirtualItems().map((row) => {
          const p = places[row.index]!;
          return (
            <li key={row.key} ref={rows.measureElement} data-index={row.index} className="absolute inset-x-0 top-0" style={{ transform: `translateY(${row.start}px)` }}>
              <button
                type="button"
                data-index={row.index}
                data-place={p.key}
                aria-current={p.key === selected}
                onClick={() => onSelect(p.key)}
                onPointerEnter={(e) => e.pointerType === 'mouse' && enter(p)}
                onPointerLeave={leave}
                onFocus={(e) => e.target.matches(':focus-visible') && enter(p)}
                onBlur={leave}
                className="row flex w-full gap-3 border-b border-line px-4 py-3 text-left"
              >
                <span className="flex w-10 shrink-0 justify-center pt-1"><PlaceMark place={p} /></span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{show(p.name)}</span>
                  <span className="block text-[13px] max-md:inline">{p.tag && <span className="mr-1.5"><PlaceTag place={p} /></span>}<Summary text={p.summary} /></span>
                  {p.members && !p.event && <span className="block text-[13px]">{groupLine(p)}</span>}
                  {p.members && matchLine(p) && <span className="block truncate text-[13px]">{show(matchLine(p))}</span>}
                  {p.passedOn && <span className="mt-1 flex items-center gap-1.5 text-[13px]"><Tag kind="pass">{t('已通过', 'Passed')}</Tag>{formatDate(p.passedOn)}</span>}
                  {p.extra && <span className={clsx('block text-[13px]', !p.passedOn && "max-md:inline max-md:before:content-['_·_']")}>{p.extra}</span>}
                  {p.warning && !p.candidates.length && <span className="line-clamp-2 text-[13px] text-muted">{p.warning}</span>}
                  <span className="block truncate text-[13px] text-muted">{p.away && `${p.away} · `}{listedType(p.type) && <><span className="text-ink">{listedType(p.type)}</span> · </>}{show(p.where)}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
});
