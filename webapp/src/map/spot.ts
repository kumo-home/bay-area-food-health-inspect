import { Marker, type Map as MapLibre } from 'maplibre-gl';

export interface LngLat { lng: number; lat: number }
interface Handlers {
  /** Dragging, position not set yet */
  move(at: LngLat): void;
  /** Let go, or press direction keys to stop */
  drop(at: LngLat): void;
}

// Use black and white for pin bodies; reserve colors for inspection results.
const SHAPE = '<svg width="32" height="42" viewBox="0 0 32 42" aria-hidden="true"><path d="M16 40.5C11 32 3 25.5 3 15.5a13 13 0 0 1 26 0C29 25.5 21 32 16 40.5Z" fill="var(--ink)" stroke="var(--surface)" stroke-width="2.5" stroke-linejoin="round"/><circle cx="16" cy="15.5" r="4.5" fill="var(--surface)"/></svg>';
/** Your finger covers the needle tip; when dragging, lift the pin up by this much */
const LIFT = 36;
const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/**
 * Pin representing the selected location. No drag handling from Marker: it doesn't receive events
 * when mouse is released on the panel, and the pin stays stuck to the mouse.
 */
export class Spot {
  readonly el = document.createElement('div');
  private marker: Marker;
  private shown = false;
  private at: LngLat = { lng: 0, lat: 0 };
  private timer = 0;
  private stopDrag: (() => void) | null = null;

  /** room is the area not obscured by the panel: left, top, right, bottom (in pixels) */
  constructor(private map: MapLibre, private room: () => [number, number, number, number], private on: Handlers) {
    const el = this.el;
    el.className = 'spot';
    el.tabIndex = 0;
    el.setAttribute('role', 'button');
    el.innerHTML = SHAPE;
    this.marker = new Marker({ element: el, anchor: 'bottom' });
    // When pinning, the map doesn't move and isn't considered a map click.
    for (const type of ['mousedown', 'touchstart', 'click', 'dblclick']) el.addEventListener(type, (e) => e.stopPropagation());
    el.addEventListener('pointerdown', (e) => this.grab(e));
    el.addEventListener('keydown', (e) => this.key(e));
  }

  label(text: string) {
    this.el.title = text;
    this.el.setAttribute('aria-label', text);
  }

  place(at: LngLat | null) {
    this.cancel();
    if (at) {
      this.at = at;
      this.marker.setLngLat(at);
      if (!this.shown) this.marker.addTo(this.map);
    } else if (this.shown) this.marker.remove();
    this.shown = !!at;
  }

  /** Location changed from elsewhere, or map is closed: drag and pending button actions are invalid */
  cancel() {
    this.stopDrag?.();
    clearTimeout(this.timer);
  }

  private to(x: number, y: number) {
    const [left, top, right, bottom] = this.room();
    // Don't let the needle poke below the panel or drawer, or you'll never get it back.
    const { lng, lat } = this.map.unproject([Math.max(left, Math.min(right, x)), Math.max(top, Math.min(bottom, y))]);
    this.at = { lng, lat };
    this.marker.setLngLat(this.at);
    this.on.move(this.at);
  }

  private grab(e: PointerEvent) {
    if (!e.isPrimary || e.button !== 0) return;
    const { el } = this;
    this.cancel();
    const from = this.at;
    const tip = this.map.project(from);
    let moved = false;
    el.setPointerCapture(e.pointerId);
    const move = (m: PointerEvent) => {
      if (m.pointerId !== e.pointerId) return;
      const dx = m.clientX - e.clientX;
      const dy = m.clientY - e.clientY;
      const far = Math.hypot(dx, dy);
      if (!moved && far < 4) return; // Just clicked
      moved = true;
      el.dataset.held = '';
      this.to(tip.x + dx, tip.y + dy - (e.pointerType === 'mouse' ? 0 : Math.min(LIFT, far)));
    };
    const finish = (keep: boolean) => {
      this.stopDrag = null;
      delete el.dataset.held;
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', lost);
      if (!moved) return;
      if (keep) this.on.drop(this.at);
      else {
        this.at = from;
        this.marker.setLngLat(from);
        this.on.move(from);
      }
    };
    const up = (u: PointerEvent) => { if (u.pointerId === e.pointerId) finish(true); };
    // Call in, swipe away: put back where it belongs
    const lost = (u: PointerEvent) => { if (u.pointerId === e.pointerId) finish(false); };
    this.stopDrag = () => finish(false);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', lost);
  }

  private key(e: KeyboardEvent) {
    const step = ARROWS[e.key];
    if (!step && e.key !== 'Enter') return;
    e.preventDefault();
    e.stopPropagation();
    clearTimeout(this.timer);
    if (!step) return this.on.drop(this.at);
    const size = e.shiftKey ? 60 : 12;
    const p = this.map.project(this.at);
    this.to(p.x + step[0] * size, p.y + step[1] * size);
    // Connect and update automatically—no need to recalculate lists every time.
    this.timer = window.setTimeout(() => this.on.drop(this.at), 500);
  }
}
