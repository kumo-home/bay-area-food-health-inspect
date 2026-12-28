/** Left and right edge in px, from the inside of the track */
export type Slot = [left: number, right: number];

/** Past the end the block gives way less and less, like rubber. */
export const rubber = (over: number, width: number) => (over * width * 0.55) / (width + 0.55 * Math.abs(over));

/** Edges of the block while a finger or the mouse holds it. At an end of the track it is squeezed, not pushed out. */
export function heldAt(left: number, width: number, track: number): Slot {
  const last = track - width;
  if (left < 0) return [0, width - rubber(-left, width)];
  if (left > last) return [last + rubber(left - last, width), track];
  return [left, left + width];
}

/** px per ms. Faster than this on release is a flick. */
const FLICK = 0.11;
/** How long the block would keep gliding, in ms */
const GLIDE = 120;

/** Which option the block lands on when it is let go. A flick moves on by at least one. */
export function landing(slots: Slot[], held: Slot, speed: number, from: number): number {
  const at = (held[0] + held[1]) / 2 + speed * GLIDE;
  const away = slots.map(([l, r]) => Math.abs((l + r) / 2 - at));
  const near = away.indexOf(Math.min(...away));
  if (near !== from || Math.abs(speed) < FLICK) return near;
  return Math.min(slots.length - 1, Math.max(0, near + Math.sign(speed)));
}
