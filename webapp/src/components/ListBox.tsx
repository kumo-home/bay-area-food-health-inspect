import { type Ref, useEffect, useImperativeHandle, useLayoutEffect, useRef } from 'react';

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const ease = (x: number) => (x < 0.5 ? 4 * x ** 3 : 1 - (2 - 2 * x) ** 3 / 2);
const clamp = (x: number) => Math.min(1, Math.max(0, x));

type Point = readonly [number, number];
/** Corners of the opening, seen from above at an angle: left, back, right, front */
const [L, B, R, F] = [[8, 18], [24, 10], [40, 18], [24, 26]] as const satisfies readonly Point[];
const DEEP = 16;
/** How far a flap reaches straight up, in the same projection */
const RISE = 9;
interface Flap { hinge: readonly [Point, Point]; /** where its free edge is when it lies flat, outside the box */ out: Point; back: boolean; rest: number }
/** Drawing order. The first pair folds in first and ends up under the second, as on a real carton */
const FLAPS: Flap[] = [
  { hinge: [F, R], out: [8, 4], back: false, rest: -35 },
  { hinge: [L, B], out: [-8, -4], back: true, rest: 25 },
  { hinge: [L, F], out: [-8, 4], back: false, rest: -35 },
  { hinge: [B, R], out: [8, -4], back: true, rest: 25 },
];
const poly = (...points: Point[]) => `M${points.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join('L')}Z`;
const down = ([x, y]: Point): Point => [x, y + DEEP];

/** Angle of a flap: 0 is flat outside, 90 upright, 180 closed. `shut` runs from 0 (open) to 1 (closed) */
function flapAt({ hinge: [a, b], out, rest }: Flap, i: number, shut: number) {
  const angle = rest + (180 - rest) * ease(clamp(i < 2 ? shut / 0.7 : (shut - 0.3) / 0.7));
  const [cos, sin] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)];
  const move = ([x, y]: Point): Point => [x + out[0] * cos, y + out[1] * cos - RISE * sin];
  return { d: poly(a, b, move(b), move(a)), over: angle > 90 };
}

/** The box on one page hands its place over to the box on the next page, so it looks like one box that travels */
let handed: { from: DOMRect; at: number } | null = null;

export interface ListBoxHandle {
  /** Something flies from this element into the box */
  toss(from: HTMLElement, name: string): void;
  /** Something comes back out: onto this element, or without one it is thrown away */
  take(name: string, to?: HTMLElement): void;
  /** Close the flaps, then call `then` */
  shut(then: () => void): void;
  /** Call right before the page with the other box replaces this one */
  handOver(): void;
}

/** A name tag above the page, the size of a button. Its corner is moved with transforms */
function tag(name: string) {
  const el = document.createElement('div');
  el.textContent = name;
  el.className = 'pointer-events-none fixed top-0 left-0 z-50 flex h-8 max-w-55 items-center overflow-hidden rounded-lg bg-ink px-3 font-semibold whitespace-nowrap text-surface';
  el.style.transformOrigin = '0 0';
  document.body.append(el);
  return el;
}
/** Size of the block that goes through the opening */
const [BLOCK_W, BLOCK_H] = [13, 9];
const STEPS = 14;
const along = (at: (p: number) => Keyframe) => Array.from({ length: STEPS + 1 }, (_, i) => at(i / STEPS));

/** The user's list, drawn as a carton: open while they pick, closed on the list page. The bubble says how many places are in it */
export function ListBox({ open, count, ref }: { open: boolean; count: number; ref?: Ref<ListBoxHandle> }) {
  const box = useRef<HTMLSpanElement>(null);
  const art = useRef<SVGSVGElement>(null);
  const item = useRef<SVGRectElement>(null);
  const bubble = useRef<HTMLSpanElement>(null);
  const paths = useRef<(SVGPathElement | null)[]>([]);
  const frame = useRef(0);
  const now = useRef(open ? 0 : 1);
  /** On the way in, not counted yet */
  const flying = useRef(new Set<Animation>());
  const leaving = useRef(new Set<Animation>());
  const total = useRef(count);
  const shown = useRef(count);

  const draw = (shut: number) => {
    now.current = shut;
    FLAPS.forEach((flap, i) => {
      const { d, over } = flapAt(flap, i, shut);
      const [behind, front] = [paths.current[i * 2], paths.current[i * 2 + 1]];
      // Back flaps are behind the opening until they fold over it
      const inFront = !flap.back || over;
      behind?.setAttribute('d', inFront ? '' : d);
      front?.setAttribute('d', inFront ? d : '');
      front?.setAttribute('fill', over ? 'var(--surface)' : 'var(--sunken)');
    });
  };
  const swing = (to: 0 | 1, ms: number, then?: () => void) => {
    cancelAnimationFrame(frame.current);
    const from = now.current;
    if (still() || from === to) {
      draw(to);
      then?.();
      return;
    }
    const start = performance.now();
    const step = (t: number) => {
      const x = clamp((t - start) / ms);
      draw(from + (to - from) * x);
      if (x < 1) frame.current = requestAnimationFrame(step);
      else then?.();
    };
    frame.current = requestAnimationFrame(step);
  };
  const say = (n: number) => {
    const el = bubble.current!;
    const [more, less] = [n > shown.current, n < shown.current];
    shown.current = n;
    el.textContent = String(n);
    el.style.visibility = n ? '' : 'hidden';
    if (more && !still()) el.animate([{ transform: 'scale(0.6)' }, { transform: 'scale(1.3)', offset: 0.45 }, {}], { duration: 320, easing: 'ease-out' });
    if (less && n && !still()) el.animate([{}, { transform: 'scale(0.75)', offset: 0.4 }, {}], { duration: 240, easing: 'ease-out' });
  };
  /** Drops through the opening, behind the front walls, and the box gives a little */
  const drop = () => {
    item.current?.animate([{ transform: 'translateY(-14px)', opacity: 1 }, { transform: 'translateY(16px)', opacity: 1 }], { duration: 190, easing: 'cubic-bezier(0.5, 0, 0.9, 0.6)' });
    art.current?.animate([{}, { transform: 'scale(1.06, 0.9)', offset: 0.4 }, { transform: 'scale(0.98, 1.03)', offset: 0.7 }, {}], { duration: 300, delay: 150, easing: 'ease-out' });
  };
  /** Where the block is when it is just above the opening */
  const mouth = () => {
    const b = art.current!.getBoundingClientRect();
    return [b.left + b.width / 2 - BLOCK_W / 2, b.top + b.height * 0.1] as const;
  };
  /** From a button into the box. An arc: up first, then down into the opening. It shrinks mostly near the end, so the name can be read */
  const arc = (el: HTMLElement, button: DOMRect) => {
    const { offsetWidth: w, offsetHeight: h } = el;
    const small = BLOCK_W / w;
    const [x0, y0] = [button.left, button.top];
    const [x1, y1] = mouth();
    const [mx, my] = [x0 + (x1 - x0) * 0.35, Math.min(y0, y1) - 36];
    return along((p) => {
      const q = 1 - p;
      const s = 1 + (small - 1) * p ** 2.2;
      const high = 1 + (BLOCK_H / h / small - 1) * p ** 4; // ends as the small block that drops in
      return { transform: `translate(${q * q * x0 + 2 * q * p * mx + p * p * x1}px, ${q * q * y0 + 2 * q * p * my + p * p * y1}px) scale(${s}, ${s * high})`, color: p > 0.6 ? 'transparent' : 'var(--surface)' };
    });
  };
  /** Out of the box and away: up and to the right, then it falls and fades. Stays inside the window */
  const away = (el: HTMLElement) => {
    const { offsetWidth: w, offsetHeight: h } = el;
    const small = BLOCK_W / w;
    const [x0, y0] = mouth();
    const far = Math.max(40, Math.min(150, innerWidth - w - 12 - x0));
    return along((p) => {
      const grown = 1 - (1 - clamp(p / 0.45)) ** 2;
      const s = small + (1 - small) * grown;
      const high = 1 + (BLOCK_H / h / small - 1) * (1 - grown) ** 2;
      const up = 150 * (1 - (1 - p / 0.6) ** 2); // highest at 60%
      return { transform: `translate(${x0 + far * p}px, ${y0 - up}px) rotate(${7 * p * p}deg) scale(${s}, ${s * high})`, color: p < 0.15 ? 'transparent' : 'var(--surface)', opacity: 1 - clamp((p - 0.65) / 0.35) };
    });
  };
  const landed = () => {
    drop();
    setTimeout(() => { if (bubble.current) say(Math.max(shown.current, total.current - flying.current.size)); }, 170);
  };

  useLayoutEffect(() => {
    draw(open ? 0 : 1);
    say(count);
    const from = handed && performance.now() - handed.at < 600 ? handed.from : null;
    handed = null;
    if (!from || still()) return;
    const to = box.current!.getBoundingClientRect();
    const [x, y] = [from.left - to.left, from.top - to.top];
    const scale = from.width / to.width;
    // Lift a little on the way, then set down
    const trip = box.current!.animate([
      { transform: `translate(${x}px, ${y}px) scale(${scale})`, easing: 'cubic-bezier(0.45, 0, 0.3, 1)' },
      { transform: `translate(0, ${y < 0 ? 0 : -5}px)`, offset: 0.85, easing: 'ease-in' },
      {},
    ], { duration: 440 });
    if (!open) return () => trip.cancel();
    draw(1);
    const timer = setTimeout(() => swing(0, 340), 300);
    return () => {
      trip.cancel();
      clearTimeout(timer);
    };
    // Only when the box appears
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => () => {
    cancelAnimationFrame(frame.current);
    for (const flight of [...flying.current, ...leaving.current]) flight.cancel();
  }, []);
  useEffect(() => {
    const more = count > total.current;
    total.current = count;
    if (more && flying.current.size) return; // the bubble counts it when it lands
    if (count === shown.current) return;
    if (more && open && !still()) landed(); // picked on the map: nothing to fly from
    else say(Math.max(0, count - flying.current.size));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count]);

  useImperativeHandle(ref, () => ({
    toss: (from, name) => {
      if (still()) return;
      const ghost = tag(name);
      const flight = ghost.animate(arc(ghost, from.getBoundingClientRect()), { duration: 460, easing: 'cubic-bezier(0.3, 0.1, 0.7, 1)', fill: 'forwards' });
      flying.current.add(flight);
      flight.oncancel = () => ghost.remove();
      flight.onfinish = () => {
        flying.current.delete(flight);
        ghost.remove();
        landed();
      };
    },
    take: (name, to) => {
      if (still()) return;
      // The block comes up behind the front walls, then turns into the name
      const pop = item.current!.animate([{ transform: 'translateY(16px)', opacity: 1 }, { transform: 'translateY(-14px)', opacity: 1 }], { duration: 130, easing: 'cubic-bezier(0.1, 0.4, 0.5, 1)' });
      art.current!.animate([{}, { transform: 'scale(0.96, 1.08)', offset: 0.45 }, { transform: 'scale(1.02, 0.97)', offset: 0.75 }, {}], { duration: 280, easing: 'ease-out' });
      pop.onfinish = () => {
        if (!art.current) return;
        const ghost = tag(name);
        const back = to?.isConnected ? to.getBoundingClientRect() : null;
        const flight = back
          ? ghost.animate(arc(ghost, back), { duration: 420, easing: 'cubic-bezier(0.3, 0.1, 0.7, 1)', direction: 'reverse', fill: 'both' })
          : ghost.animate(away(ghost), { duration: 720, easing: 'cubic-bezier(0.25, 0.4, 0.6, 1)', fill: 'both' });
        if (back) ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 110, delay: 310, fill: 'forwards' });
        leaving.current.add(flight);
        flight.oncancel = () => ghost.remove();
        flight.onfinish = () => {
          leaving.current.delete(flight);
          ghost.remove();
        };
      };
    },
    shut: (then) => swing(1, 340, then),
    handOver: () => { handed = { from: box.current!.getBoundingClientRect(), at: performance.now() }; },
  }));

  const line = { stroke: 'currentColor', strokeWidth: 1.75, strokeLinejoin: 'round' as const };
  const flap = (i: number, front: boolean) => <path key={`${i}${front}`} ref={(el) => { paths.current[i * 2 + (front ? 1 : 0)] = el; }} fill="var(--sunken)" {...line} />;
  return (
    <span ref={box} aria-hidden className="relative z-20 block w-11 shrink-0">
      <svg ref={art} viewBox="0 0 48 44" className="block w-full origin-bottom overflow-visible text-ink">
        {flap(1, false)}{flap(3, false)}
        <path d={poly(L, B, R, F)} fill="color-mix(in srgb, var(--surface) 72%, #000)" {...line} />
        <rect ref={item} x="17.5" y="13" width="13" height="9" rx="2" fill="currentColor" opacity="0" />
        <path d={poly(L, F, down(F), down(L))} fill="var(--surface)" {...line} />
        <path d={poly(F, R, down(R), down(F))} fill="var(--sunken)" {...line} />
        {FLAPS.map((_, i) => flap(i, true))}
      </svg>
      <span ref={bubble} className="absolute -top-1.5 -right-2 flex h-5 min-w-5 items-center justify-center rounded-full bg-ink px-1 text-xs font-semibold text-surface ring-2 ring-surface" />
    </span>
  );
}
