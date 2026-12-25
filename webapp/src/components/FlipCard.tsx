import { IconArrowForwardUp } from '@tabler/icons-react';
import clsx from 'clsx';
import { type CSSProperties, type PointerEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import type { Kind } from '../lib/types';
import { COLOR_NAME } from './ui';

const isBack = (turn: number) => Math.abs(turn / 180) % 2 === 1;
/** 拖过这么多度就翻过去，不到就弹回来 */
const ENOUGH = 55;
/** 鼠标在卡片边上时最多歪几度 */
const TILT = 4;

interface Props {
  kind: Kind;
  back: boolean;
  front: ReactNode;
  reverse: ReactNode;
  /** 按钮的说明：翻过去看什么 */
  label: string;
  small?: boolean;
  onFlip(back: boolean): void;
}

/** 可以翻面的玻璃卡片。点一下翻面，也可以左右拖着翻。文字都是真的文字，按钮盖在最上面 */
export function FlipCard({ kind, back, front, reverse, label, small, onFlip }: Props) {
  const [turn, setTurn] = useState(back ? -180 : 0);
  const [held, setHeld] = useState(false);
  const card = useRef<HTMLElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; width: number; by: number; on: boolean } | null>(null);
  /** 刚拖过，松手时那一下不算点击。键盘按的（detail 是 0）照样算 */
  const dragged = useRef(false);
  const timer = useRef(0);

  // 在设置里换了视图，卡片也跟着翻
  useEffect(() => setTurn((now) => (isBack(now) === back ? now : now + (back ? -180 : 180))), [back]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const flip = (by: number) => {
    const next = turn + by;
    setTurn(next);
    clearTimeout(timer.current);
    // 换视图要重画地图和列表，等翻面动画先开始再换，不然会卡一下
    timer.current = window.setTimeout(() => onFlip(isBack(next)), 60);
  };
  const down = (e: PointerEvent) => {
    dragged.current = false;
    if (e.button === 0) drag.current = { x: e.clientX, y: e.clientY, width: e.currentTarget.clientWidth, by: 0, on: false };
  };
  /** 卡片跟着鼠标微微歪一点，反光也跟着走 */
  const lean = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    const box = card.current!.getBoundingClientRect();
    // 拖着的时候鼠标会跑到卡片外面
    const within = (n: number) => Math.min(1, Math.max(0, n));
    const [x, y] = [within((e.clientX - box.left) / box.width), within((e.clientY - box.top) / box.height)];
    const set = (name: string, value: string) => card.current!.style.setProperty(name, value);
    set('--x', `${x * 100}%`);
    set('--y', `${y * 100}%`);
    set('--tilt-x', `${(0.5 - y) * 2 * TILT}deg`);
    set('--tilt-y', `${(x - 0.5) * 2 * TILT}deg`);
  };
  const rest = () => ['--x', '--y', '--tilt-x', '--tilt-y'].forEach((name) => card.current!.style.removeProperty(name));
  const move = (e: PointerEvent) => {
    lean(e);
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    if (!d.on) {
      if (Math.abs(dx) < 6 || Math.abs(dx) < Math.abs(e.clientY - d.y)) return;
      d.on = dragged.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      setHeld(true);
    }
    d.by = Math.max(-180, Math.min(180, (dx / d.width) * 180));
    body.current!.style.setProperty('--turn', `${turn + d.by}deg`);
  };
  const up = (cancelled: boolean) => {
    const d = drag.current;
    drag.current = null;
    if (!d?.on) return;
    setHeld(false);
    body.current!.style.setProperty('--turn', `${turn}deg`);
    if (!cancelled && Math.abs(d.by) > ENOUGH) flip(Math.sign(d.by) * 180);
  };

  const hidden = isBack(turn);
  const side = (reversed: boolean, children: ReactNode) => (
    <div aria-hidden={hidden !== reversed} className={clsx('flip-side', reversed && 'flip-back')}>
      {children}
    </div>
  );
  return (
    <section ref={card} className={clsx('flip', small && 'small', held && 'held', kind === 'conditional_pass' && 'bright')} style={{ '--card': `var(--color-${COLOR_NAME[kind]}-card)` } as CSSProperties}>
      <div className="flip-tilt">
        <div ref={body} className="flip-body" style={{ '--turn': `${turn}deg` } as CSSProperties}>
          {side(false, front)}
          {side(true, reverse)}
        </div>
      </div>
      <button type="button" aria-label={label} className="flip-button" onPointerDown={down} onPointerMove={move} onPointerUp={() => up(false)} onPointerCancel={() => up(true)} onPointerLeave={rest}
        onClick={(e) => { if (!dragged.current || !e.detail) flip(hidden ? 180 : -180); }} />
    </section>
  );
}

/** 卡片角上的箭头，提示可以翻面 */
export function FlipHint({ children }: { children?: ReactNode }) {
  return <span className="flip-hint">{children}<IconArrowForwardUp size={18} aria-hidden /></span>;
}
