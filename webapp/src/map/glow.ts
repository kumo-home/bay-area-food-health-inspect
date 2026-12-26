import type { Map as MapLibre } from 'maplibre-gl';
import { drawImage } from './pins';

/** Radius when red glow is brightest. The dimmest ring is drawn by the map's own glow layer and stays fixed. */
const RADIUS = 33;
const BLUR = 0.75;

interface Spot { x: number; y: number }
/** Icons atop red glow: image ID and zoom level */
export interface Shape extends Spot { key?: string; icon: string; size: number }

/** Animate a separate glow image with CSS opacity to avoid redrawing the map every frame. Cut out
 * marker shapes to keep the glow behind them. Hide it while moving and redraw once the map settles. */
export class Glow {
  private sheet = document.createElement('canvas');
  private halo: HTMLCanvasElement | null = null;
  private shapes = new Map<string, HTMLCanvasElement>();

  constructor(private map: MapLibre) {
    this.sheet.className = 'glow-sheet';
    this.sheet.setAttribute('aria-hidden', 'true');
    map.getCanvas().after(this.sheet);
  }

  setColor(rgb: string) {
    const c = document.createElement('canvas');
    c.width = c.height = RADIUS * 4;
    const g = c.getContext('2d')!;
    const shade = g.createRadialGradient(RADIUS * 2, RADIUS * 2, 0, RADIUS * 2, RADIUS * 2, RADIUS * 2);
    for (let n = 0; n <= 10; n++) {
      const t = Math.min(1, (1 - n / 10) / BLUR);
      shade.addColorStop(n / 10, `rgba(${rgb}, ${0.75 * t * t * (3 - 2 * t)})`);
    }
    g.fillStyle = shade;
    g.fillRect(0, 0, c.width, c.height);
    this.halo = c;
  }

  hide() {
    this.sheet.classList.remove('on');
  }

  draw(spots: Spot[], over: Shape[]) {
    if (!spots.length || !this.halo) return this.hide();
    const { clientWidth: w, clientHeight: h } = this.map.getContainer();
    const ratio = Math.min(2, devicePixelRatio || 1);
    const { sheet } = this;
    const [pw, ph] = [Math.round(w * ratio), Math.round(h * ratio)];
    if (sheet.width !== pw || sheet.height !== ph) [sheet.width, sheet.height] = [pw, ph];
    const g = sheet.getContext('2d')!;
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.clearRect(0, 0, w, h);
    for (const { x, y } of spots) g.drawImage(this.halo, x - RADIUS, y - RADIUS, RADIUS * 2, RADIUS * 2);
    g.globalCompositeOperation = 'destination-out';
    for (const { x, y, icon, size } of over) {
      const c = this.shape(icon);
      if (!c) continue;
      const [cw, ch] = [(c.width / 2) * size, (c.height / 2) * size]; // The map is rendered at two times scale.
      g.drawImage(c, x - cw / 2, y - ch / 2, cw, ch);
    }
    sheet.classList.add('on');
  }

  private shape(icon: string) {
    const known = this.shapes.get(icon);
    if (known) return known;
    const image = drawImage(icon);
    if (!image) return null;
    if (this.shapes.size > 400) this.shapes.clear();
    const c = document.createElement('canvas');
    [c.width, c.height] = [image.width, image.height];
    c.getContext('2d')!.putImageData(image, 0, 0);
    this.shapes.set(icon, c);
    return c;
  }
}
