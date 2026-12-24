import clsx from 'clsx';
import { type KeyboardEvent, type PointerEvent, type ReactNode, type Ref, useRef } from 'react';
import { t } from '../lib/lang';

/** h 为 null 时占满高度 */
export interface Size { w: number; h: number | null }
export interface Limit { w: number; minW: number; maxW: number; minH: number }

export const LIST: Limit = { w: 380, minW: 320, maxW: 560, minH: 360 };
export const DETAIL: Limit = { w: 400, minW: 320, maxW: 640, minH: 280 };

const GAP = 12;
/** 两侧面板之外还要放设置、搜索栏边距和至少 320px 的搜索栏。 */
export function needsSinglePanel(width: number, listRoom: number, detailWidth: number) {
  return width - listRoom - (detailWidth + GAP) - 50 - GAP * 2 < 320;
}
/** 两块面板都拉到最宽，中间也给地图留 200px */
const widest = (limit: Limit) => Math.max(limit.minW, Math.min(limit.maxW, Math.floor((innerWidth - GAP * 2 - 200) / 2)));
export const fitWidth = (w: number, limit: Limit) => Math.min(widest(limit), Math.max(limit.minW, Math.round(w)));

interface Props {
  side: 'left' | 'right';
  label: string;
  limit: Limit;
  size: Size;
  onSize(s: Size): void;
  className?: string;
  ref?: Ref<HTMLDivElement>;
  children: ReactNode;
}

/** 电脑和平板上的浮动面板：拖里侧的边、底边或角调整大小，双击恢复，方向键也能调 */
export function Panel({ side, label, limit, size, onSize, className, ref, children }: Props) {
  const drag = useRef<{ x: number; y: number; w: number; h: number; next: Size } | null>(null);
  const out = side === 'left' ? 1 : -1;
  const width = fitWidth(size.w, limit);
  const full = innerHeight - GAP * 2;

  const box = (e: { currentTarget: HTMLElement }) => e.currentTarget.parentElement!;
  const fitHeight = (h: number) => (h > full - 16 ? null : Math.max(limit.minH, Math.round(h)));
  const paint = (el: HTMLElement, s: Size) => {
    el.style.width = `${fitWidth(s.w, limit)}px`;
    el.style.height = s.h === null ? '100%' : `${s.h}px`;
  };

  const handle = (axis: 'x' | 'y' | 'xy') => ({
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (e.button) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { x: e.clientX, y: e.clientY, w: width, h: box(e).offsetHeight, next: size };
    },
    // 拖的时候直接改样式，不重新渲染列表和地图；松手才存
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      const d = drag.current;
      if (!d) return;
      d.next = {
        w: axis === 'y' ? size.w : fitWidth(d.w + (e.clientX - d.x) * out, limit),
        h: axis === 'x' ? size.h : fitHeight(d.h + e.clientY - d.y),
      };
      paint(box(e), d.next);
    },
    onPointerUp: () => {
      const d = drag.current;
      drag.current = null;
      if (d && (d.next.w !== size.w || d.next.h !== size.h)) onSize(d.next);
    },
    onPointerCancel: (e: PointerEvent<HTMLElement>) => {
      drag.current = null;
      paint(box(e), size);
    },
    onDoubleClick: () => onSize({ w: axis === 'y' ? size.w : limit.w, h: axis === 'x' ? size.h : null }),
  });
  const keys = (axis: 'x' | 'y') => (e: KeyboardEvent<HTMLElement>) => {
    const step = (axis === 'x' ? { ArrowRight: 24 * out, ArrowLeft: -24 * out } : { ArrowDown: 24, ArrowUp: -24 } as Record<string, number>)[e.key as 'ArrowRight'];
    if (!step) return;
    e.preventDefault();
    onSize(axis === 'x' ? { ...size, w: fitWidth(width + step, limit) } : { ...size, h: fitHeight(box(e).offsetHeight + step) });
  };

  const inner = side === 'left' ? '-right-3' : '-left-3';
  return (
    <div
      ref={ref}
      className={clsx('group absolute top-3 z-10 max-h-[calc(100%-24px)]', side === 'left' ? 'left-3' : 'right-3', className)}
      style={{ width, height: size.h ?? '100%' }}
    >
      <aside aria-label={label} className="floating flex h-full flex-col overflow-hidden rounded-2xl">{children}</aside>
      <div
        role="separator"
        tabIndex={0}
        aria-orientation="vertical"
        aria-label={t(`调整${label}宽度`, `Resize ${label.toLowerCase()} width`)}
        aria-valuenow={width}
        aria-valuemin={limit.minW}
        aria-valuemax={widest(limit)}
        title={t('拖动调整宽度，双击恢复', 'Drag to resize, double-click to reset')}
        className={clsx('grip inset-y-4 w-3 cursor-col-resize', inner)}
        {...handle('x')}
        onKeyDown={keys('x')}
      ><i className="h-8 w-1" /></div>
      <div
        role="separator"
        tabIndex={0}
        aria-orientation="horizontal"
        aria-label={t(`调整${label}高度`, `Resize ${label.toLowerCase()} height`)}
        aria-valuenow={size.h ?? full}
        aria-valuemin={limit.minH}
        aria-valuemax={full}
        title={t('拖动调整高度，双击恢复', 'Drag to resize, double-click to reset')}
        className="grip inset-x-4 -bottom-3 h-3 cursor-row-resize"
        {...handle('y')}
        onKeyDown={keys('y')}
      ><i className="h-1 w-8" /></div>
      <div aria-hidden className={clsx('grip -bottom-3 size-7', inner, side === 'left' ? 'cursor-nwse-resize' : 'cursor-nesw-resize')} {...handle('xy')} />
    </div>
  );
}
