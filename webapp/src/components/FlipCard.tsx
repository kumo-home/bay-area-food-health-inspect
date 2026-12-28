import { IconArrowForwardUp } from '@tabler/icons-react';
import clsx from 'clsx';
import { type CSSProperties, type PointerEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import type { Kind } from '../lib/types';
import { COLOR_NAME } from './ui';

const isBack = (turn: number) => Math.abs(turn / 180) % 2 === 1;
/** Drag to flip, snap back if not enough distance */
const ENOUGH = 55;
/** Max tilt angle when mouse is on card edge? */
const TILT = 4;

interface Props {
  kind: Kind;
  /** Another color than the result's. ink: dark text on a light card */
  paint?: { card: string; ink?: string };
  back: boolean;
  front: ReactNode;
  reverse: ReactNode;
  /** Flip to see what */
  label: string;
  small?: boolean;
  onFlip(back: boolean): void;
}

/** Flipable glass card. Tap to flip or drag left/right. All text is real. Buttons on top. */
export function FlipCard({ kind, paint, back, front, reverse, label, small, onFlip }: Props) {
  const [turn, setTurn] = useState(back ? -180 : 0);
  const [held, setHeld] = useState(false);
  const card = useRef<HTMLElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; width: number; by: number; on: boolean } | null>(null);
  /** Just dragged; the release isn't counted as a click. Keyboard input (detail = 0) still counts. */
  const dragged = useRef(false);
  const timer = useRef(0);

  // Changed view in settings, and the card flips accordingly.
  useEffect(() => setTurn((now) => (isBack(now) === back ? now : now + (back ? -180 : 180))), [back]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const flip = (by: number) => {
    const next = turn + by;
    setTurn(next);
    clearTimeout(timer.current);
    // When switching views, redraw the map and list after the flip animation starts, otherwise it will stutter.
    timer.current = window.setTimeout(() => onFlip(isBack(next)), 60);
  };
  const down = (e: PointerEvent) => {
    dragged.current = false;
    if (e.button === 0) drag.current = { x: e.clientX, y: e.clientY, width: e.currentTarget.clientWidth, by: 0, on: false };
  };
  /** Card tilts slightly with mouse, reflection follows. */
  const lean = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    const box = card.current!.getBoundingClientRect();
    // Mouse moves outside card when dragging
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
    <section ref={card} className={clsx('flip', small && 'small', held && 'held', (paint ? paint.ink : kind === 'conditional_pass') && 'bright')} style={{ '--card': paint?.card ?? `var(--color-${COLOR_NAME[kind]}-card)`, ...(paint?.ink && { '--dark': paint.ink }) } as CSSProperties}>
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

/** Arrow on card corner hints you can flip it */
export function FlipHint({ children }: { children?: ReactNode }) {
  return <span className="flip-hint">{children}<IconArrowForwardUp size={18} aria-hidden /></span>;
}
