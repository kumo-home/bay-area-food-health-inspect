import clsx from 'clsx';
import { ToggleGroup } from 'radix-ui';
import { type PointerEvent, type ReactNode, useEffect, useLayoutEffect, useRef } from 'react';
import { heldAt, landing, type Slot } from '../lib/segment';

/** Movement before a press counts as a drag */
const SLOP = 4;
/** Longer than the transitions of .segment-block in styles.css */
const TRAVEL = 480;

interface Drag { id: number; x: number; y: number; slot: Slot; held: Slot | null; path: [time: number, x: number][] }

/** One of several options. The block behind the chosen one stretches over to the next, like rubber, and can be
 * dragged or flicked. The motion is modelled on React Bits' Rubber Segment; the code is our own and moves only
 * transforms, so it stays smooth while the map redraws. */
export function Segmented<T extends string>({ value, onChange, options, label, small, tight }: { value: T; onChange: (v: T) => void; options: [T, ReactNode][]; label: string; small?: boolean; /** Short version: one setting per line in the config */ tight?: boolean }) {
  const track = useRef<HTMLDivElement>(null);
  const block = useRef<HTMLSpanElement>(null);
  const slots = useRef<Slot[]>([]);
  /** Where the block is or is going */
  const at = useRef(-1);
  const drag = useRef<Drag | null>(null);
  const settling = useRef(0);
  const release = useRef(() => {});
  const chosen = options.findIndex(([v]) => v === value);

  const draw = ([left, right]: Slot) => {
    block.current!.style.setProperty('--left', `${left}px`);
    block.current!.style.setProperty('--right', `${right}px`);
  };
  /** While the block is dragged, the option under it is the bold one. */
  const mark = (near: number | null) => {
    track.current!.toggleAttribute('data-held', near !== null);
    track.current!.querySelectorAll('button').forEach((b, i) => b.toggleAttribute('data-near', i === near));
  };
  const measure = () => {
    const box = block.current!.getBoundingClientRect();
    slots.current = [...track.current!.querySelectorAll('button')].map((b) => {
      const r = b.getBoundingClientRect();
      return [r.left - box.left, r.right - box.left];
    });
    block.current!.style.setProperty('--track', `${box.width}px`);
    const slot = slots.current[at.current];
    if (slot && !drag.current?.held) draw(slot);
  };
  const travel = (to: number, from = at.current) => {
    const el = block.current!;
    at.current = to;
    const slot = slots.current[to];
    if (!slot) return;
    // The edge in front leaves first and the other one follows.
    el.dataset.go = to < from ? 'left' : 'right';
    draw(slot);
    clearTimeout(settling.current);
    settling.current = window.setTimeout(() => delete el.dataset.go, TRAVEL);
  };
  const choose = (to: number) => { if (to !== chosen) onChange(options[to]![0]); };

  useLayoutEffect(() => {
    if (at.current < 0) at.current = chosen;
    measure();
    const watch = new ResizeObserver(measure);
    track.current!.querySelectorAll('button').forEach((b) => watch.observe(b));
    return () => watch.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options.map(([v]) => v).join()]);
  // Changed from elsewhere, such as resetting the filters or flipping the card
  useLayoutEffect(() => {
    if (at.current !== chosen) travel(chosen);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chosen]);
  useEffect(() => () => { clearTimeout(settling.current); release.current(); }, []);

  const down = (e: PointerEvent) => {
    if (!e.isPrimary || e.button !== 0) return;
    const slot = slots.current[at.current];
    const x = e.clientX - block.current!.getBoundingClientRect().left;
    if (slot && x >= slot[0] && x <= slot[1]) drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, slot, held: null, path: [] };
  };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    const by = e.clientX - d.x;
    if (!d.held) {
      const up = Math.abs(e.clientY - d.y);
      if (Math.max(Math.abs(by), up) < SLOP) return;
      // Up or down is for the drawer or for scrolling.
      if (up > Math.abs(by)) { drag.current = null; return; }
      e.currentTarget.setPointerCapture(e.pointerId);
      delete block.current!.dataset.go;
      // The phone drawer listens on document and must not move along; the browser must not start to scroll.
      const stop = (t: TouchEvent) => { t.stopPropagation(); if (t.cancelable) t.preventDefault(); };
      addEventListener('touchmove', stop, { capture: true, passive: false });
      release.current = () => removeEventListener('touchmove', stop, true);
    }
    d.path = [...d.path.filter(([time]) => e.timeStamp - time < 100), [e.timeStamp, e.clientX]];
    d.held = heldAt(d.slot[0] + by, d.slot[1] - d.slot[0], block.current!.clientWidth);
    draw(d.held);
    mark(landing(slots.current, d.held, 0, at.current));
  };
  const drop = (e: PointerEvent, cancelled = false) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    drag.current = null;
    release.current();
    if (!d.held) return;
    mark(null);
    const path = d.path.filter(([time]) => e.timeStamp - time < 100);
    const [first, last] = [path[0], path.at(-1)];
    const speed = first && last && last[0] - first[0] >= 8 ? (last[1] - first[1]) / (last[0] - first[0]) : 0;
    const to = cancelled ? at.current : landing(slots.current, d.held, speed, at.current);
    // Which way the block still has to go from the hand
    travel(to, d.held[0] > slots.current[to]![0] ? to + 1 : to - 1);
    choose(to);
  };

  return (
    <ToggleGroup.Root ref={track} type="single" value={value} aria-label={label} className={clsx('segments relative isolate flex touch-pan-y bg-sunken select-none', tight ? 'rounded-lg p-0.5' : 'rounded-xl p-1')}
      onValueChange={(v) => { const to = options.findIndex(([x]) => x === v); if (to >= 0) { travel(to); choose(to); } }}
      onPointerDown={down} onPointerMove={move} onPointerUp={drop} onPointerCancel={(e) => drop(e, true)}
    >
      <span ref={block} aria-hidden className={clsx('segment-block', tight ? 'inset-0.5 [--round:6px]' : 'inset-1 [--round:8px]')}><i><i><i /></i></i></span>
      {options.map(([v, text]) => (
        <ToggleGroup.Item
          key={v}
          value={v}
          className={clsx(
            'flex-1 whitespace-nowrap text-muted transition-[color,transform] hover:text-ink data-[state=off]:active:scale-[0.96] data-[state=on]:font-semibold data-[state=on]:text-ink',
            tight ? 'h-7 rounded-md px-1 text-[13px] max-md:h-8' : small ? 'h-9 rounded-lg px-2 text-[13px]' : 'h-9 rounded-lg px-3',
          )}
        >
          {text}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );
}
