import { type PointerEvent, type ReactNode, useLayoutEffect, useRef, useState } from 'react';

export type Snap = 'peek' | 'half' | 'full';
const ORDER: Snap[] = ['peek', 'half', 'full'];
export const snapHeight = (s: Snap) => Math.round({ peek: 164, half: innerHeight * 0.52, full: innerHeight - 56 }[s]);

/** 手机上的底部抽屉：拖把手，松手吸到最近的一档；点一下把手也能切换 */
export function Sheet({ snap, onSnap, children }: { snap: Snap; onSnap(s: Snap): void; children: ReactNode }) {
  const [drag, setDrag] = useState<number | null>(null);
  const box = useRef<HTMLElement>(null);
  const shown = useRef(snapHeight(snap));
  const target = snapHeight(snap);
  // 换档时只移动 transform：抽屉先排成新高度，再从旧位置滑过去，列表不用每一帧重排
  useLayoutEffect(() => {
    if (drag !== null) {
      shown.current = drag;
      return;
    }
    const dy = target - shown.current;
    shown.current = target;
    if (!dy || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    box.current?.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 300, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
  }, [drag, target]);
  const from = useRef({ y: 0, h: 0, t: 0, moved: false });
  const down = (e: PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    from.current = { y: e.clientY, h: snapHeight(snap), t: e.timeStamp, moved: false };
    setDrag(from.current.h);
  };
  const move = (e: PointerEvent) => {
    if (drag === null) return;
    const dy = from.current.y - e.clientY;
    if (Math.abs(dy) > 4) from.current.moved = true;
    setDrag(Math.min(snapHeight('full'), Math.max(96, from.current.h + dy)));
  };
  const up = (e: PointerEvent) => {
    if (drag === null) return;
    const speed = (from.current.y - e.clientY) / Math.max(1, e.timeStamp - from.current.t);
    setDrag(null);
    if (!from.current.moved) return;
    // 快速一划就跳一档，慢慢拖就吸到最近的
    const at = ORDER.indexOf(snap);
    if (Math.abs(speed) > 0.5) return onSnap(ORDER[Math.min(2, Math.max(0, at + Math.sign(speed)))]!);
    onSnap(ORDER.reduce((a, b) => (Math.abs(snapHeight(b) - drag) < Math.abs(snapHeight(a) - drag) ? b : a)));
  };
  return (
    <aside
      ref={box}
      className="sheet floating absolute inset-x-0 bottom-0 z-10 flex flex-col rounded-t-2xl pb-[env(safe-area-inset-bottom)]"
      style={{ height: drag ?? target }}
    >
      <button
        type="button"
        aria-label={snap === 'full' ? '收起面板' : '展开面板'}
        className="flex h-6 w-full shrink-0 touch-none items-center justify-center"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={() => setDrag(null)}
        onClick={() => !from.current.moved && onSnap(snap === 'peek' ? 'half' : snap === 'half' ? 'full' : 'peek')}
      >
        <span className="h-1.5 w-11 rounded-full bg-line" />
      </button>
      {children}
    </aside>
  );
}
