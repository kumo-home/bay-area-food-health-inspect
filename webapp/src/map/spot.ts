import { Marker, type Map as MapLibre } from 'maplibre-gl';

export interface LngLat { lng: number; lat: number }
interface Handlers {
  /** 正在拖，位置还没定 */
  move(at: LngLat): void;
  /** 松手了，或者按方向键停下来了 */
  drop(at: LngLat): void;
}

// 图钉用正文的黑白色，彩色只留给检查结果
const SHAPE = '<svg width="32" height="42" viewBox="0 0 32 42" aria-hidden="true"><path d="M16 40.5C11 32 3 25.5 3 15.5a13 13 0 0 1 26 0C29 25.5 21 32 16 40.5Z" fill="var(--ink)" stroke="var(--surface)" stroke-width="2.5" stroke-linejoin="round"/><circle cx="16" cy="15.5" r="4.5" fill="var(--surface)"/></svg>';
/** 手指会盖住针尖，拖动时把图钉往上抬这么多 */
const LIFT = 36;
const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/**
 * 代表所选地点的图钉。没有用 Marker 自带的拖动：鼠标在面板上松开时它收不到，图钉会一直粘在鼠标上。
 */
export class Spot {
  readonly el = document.createElement('div');
  private marker: Marker;
  private shown = false;
  private at: LngLat = { lng: 0, lat: 0 };
  private timer = 0;
  private stopDrag: (() => void) | null = null;

  /** room 是没有被面板挡住的范围：左、上、右、下（像素） */
  constructor(private map: MapLibre, private room: () => [number, number, number, number], private on: Handlers) {
    const el = this.el;
    el.className = 'spot';
    el.tabIndex = 0;
    el.setAttribute('role', 'button');
    el.innerHTML = SHAPE;
    this.marker = new Marker({ element: el, anchor: 'bottom' });
    // 按在图钉上时，地图不能跟着动，也不能当成点了地图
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

  /** 地点从别处变了，或者地图要关了：手上的拖动和还没生效的按键都作废 */
  cancel() {
    this.stopDrag?.();
    clearTimeout(this.timer);
  }

  private to(x: number, y: number) {
    const [left, top, right, bottom] = this.room();
    // 不让针尖钻到面板或抽屉下面，不然就拿不回来了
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
      if (!moved && far < 4) return; // 只是点了一下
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
    // 来电话、切走应用之类：放回原处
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
    // 连着按时不必每一下都重算名单
    this.timer = window.setTimeout(() => this.on.drop(this.at), 500);
  }
}
