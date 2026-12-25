import { cardAt, cardKinds, CARDS, EVENT_ICONS, fanAngle, fanPivot } from '../lib/events';
import type { EventType, Kind, Place } from '../lib/types';

export const COLOR: Record<Kind, string> = { closure: '#cf3a2f', conditional_pass: '#f4bb24', pass: '#1b7d4b', unknown: '#616c77' };
const INK: Record<Kind, string> = { closure: '#fff', conditional_pass: '#2b2100', pass: '#fff', unknown: '#fff' };
const RATIO = 2;
const FONT = '"Instrument Sans Variable", system-ui, sans-serif';

/** frame 是卡片展开到第几格，只有事件视图用 */
export const pinId = (p: Place, frame = 0) => (p.event ? ['cards', cardKinds(p.event), p.passedOn ? 1 : 0, p.event.types.slice(0, CARDS), frame] : ['pin', p.kind, p.badge, p.passedOn ? 1 : 0, p.past ? 1 : 0, p.guess ? 1 : 0]).join('|');

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = Math.ceil(w * RATIO);
  c.height = Math.ceil(h * RATIO);
  const g = c.getContext('2d')!;
  g.scale(RATIO, RATIO);
  return g;
}

const read = (g: CanvasRenderingContext2D) => g.getImageData(0, 0, g.canvas.width, g.canvas.height);

/** 颜色之外还用形状和符号区分：关停是方块 ✕，黄牌是 !，通过是 ✓ */
function drawPin(kind: Kind, badge: string, done: boolean, past: boolean, guess: boolean): ImageData {
  const h = 26;
  const w = badge.length > 2 ? 18 + badge.length * 6 : h;
  const pad = 6;
  const g = canvas(w + pad * 2, h + pad * 2);
  const box = (grow: number, r: number) => {
    g.beginPath();
    g.roundRect(pad - grow, pad - grow, w + grow * 2, h + grow * 2, r + grow);
  };
  const r = kind === 'closure' ? 7 : h / 2;
  g.shadowColor = 'rgb(10 16 22 / .32)';
  g.shadowBlur = 5 * RATIO;
  g.shadowOffsetY = 1.5 * RATIO;
  box(1, r);
  g.fillStyle = done ? COLOR.pass : past ? COLOR.conditional_pass : '#fff';
  g.fill();
  g.shadowColor = 'transparent';
  if (done || past) {
    box(-1.5, r);
    g.fillStyle = '#fff';
    g.fill();
  }
  box(done || past ? -3 : -1, r);
  g.fillStyle = guess ? '#fff' : COLOR[kind];
  // 之后已通过的店：底色变淡，外圈是绿的
  if (done) g.globalAlpha = 0.38;
  g.fill();
  g.globalAlpha = 1;
  if (guess) {
    g.setLineDash([3, 2]);
    g.lineWidth = 1.6;
    g.strokeStyle = COLOR[kind];
    g.stroke();
    g.setLineDash([]);
  }
  const ink = guess || done ? '#22282e' : INK[kind];
  const cx = pad + w / 2;
  const cy = pad + h / 2;
  if (badge) {
    g.fillStyle = ink;
    g.font = `650 ${badge.length > 2 ? 11 : 12}px ${FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(badge, cx, cy + 0.5);
  } else drawGlyph(g, kind, cx, cy, ink);
  return read(g);
}

function drawGlyph(g: CanvasRenderingContext2D, kind: Kind, cx: number, cy: number, ink: string) {
  g.strokeStyle = ink;
  g.fillStyle = ink;
  g.lineWidth = 2.3;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.beginPath();
  if (kind === 'closure') {
    g.moveTo(cx - 4, cy - 4); g.lineTo(cx + 4, cy + 4);
    g.moveTo(cx + 4, cy - 4); g.lineTo(cx - 4, cy + 4);
  } else if (kind === 'pass') {
    g.moveTo(cx - 4.5, cy + 0.3); g.lineTo(cx - 1.3, cy + 3.6); g.lineTo(cx + 4.8, cy - 3.4);
  } else if (kind === 'conditional_pass') {
    g.moveTo(cx, cy - 5); g.lineTo(cx, cy + 1);
    g.moveTo(cx, cy + 5); g.lineTo(cx, cy + 5.01);
  } else {
    g.lineWidth = 2;
    g.moveTo(cx - 3.5, cy); g.lineTo(cx + 3.5, cy);
  }
  g.stroke();
}

/** 展开动画分几格画。每格是一张图，画过的留着 */
export const FRAMES = 14;
export const CARD = 28;

/** 事件视图的图标：一类问题一张卡片，像手里的牌一样展开。每张用查到它那次的牌色。历史事件半透明、虚线边。和 ui.tsx 里的 Cards 一样。
 *  画布以最前面那张没转时的中心为中心，所以展开时图标不会移位 */
function drawCards(kinds: Kind[], done: boolean, types: EventType[], open: number): ImageData {
  const n = types.length;
  const drop = CARD * fanPivot(open);
  const angles = types.map((_, back) => (fanAngle(back, n, open) * Math.PI) / 180);
  // 四个角转完以后离中心最远多少
  const half = CARD / 2;
  let w = 0;
  let h = 0;
  for (const a of angles) for (const x of [-half, half]) for (const y of [-half - drop, half - drop]) {
    w = Math.max(w, Math.abs(x * Math.cos(a) - y * Math.sin(a)));
    h = Math.max(h, Math.abs(x * Math.sin(a) + y * Math.cos(a) + drop));
  }
  const pad = 3; // 图标下面有字，留白小一点，字才能靠近
  w = Math.ceil(w) + pad;
  h = Math.ceil(h) + pad;
  const g = canvas(w * 2, h * 2);
  const box = (grow: number) => {
    g.beginPath();
    g.roundRect(-half - grow, -half - grow, CARD + grow * 2, CARD + grow * 2, 7 + grow);
  };
  for (let back = n - 1; back >= 0; back--) {
    const kind = kinds[back]!;
    const ink = done ? '#22282e' : INK[kind];
    g.save();
    g.translate(w, h + drop);
    g.rotate(angles[back]!);
    g.translate(0, -drop);
    if (done) {
      // 后面的卡片不透过来，不然符号会叠在一起
      g.globalCompositeOperation = 'destination-out';
      box(0.8);
      g.fill();
      g.globalCompositeOperation = 'source-over';
      g.globalAlpha = 0.75;
    } else {
      g.shadowColor = 'rgb(10 16 22 / .28)';
      g.shadowBlur = 4 * RATIO;
      g.shadowOffsetY = 1 * RATIO;
    }
    box(done ? 0 : 1);
    g.fillStyle = '#fff';
    g.fill();
    g.shadowColor = 'transparent';
    box(-0.75);
    g.fillStyle = COLOR[kind] + (done ? '38' : '');
    g.fill();
    if (done) {
      g.setLineDash([3.2, 2.4]);
      g.lineWidth = 1.6;
      g.strokeStyle = COLOR[kind];
      g.stroke();
      g.setLineDash([]);
    }
    const symbol = EVENT_ICONS[types[back]!];
    if (!symbol) drawGlyph(g, kind, 0, 0, ink);
    else {
      g.scale(0.8, 0.8);
      g.translate(-12, -12);
      g.fillStyle = g.strokeStyle = ink;
      g.lineWidth = 2;
      g.lineCap = g.lineJoin = 'round';
      if (symbol.fill) g.fill(new Path2D(symbol.fill));
      g.stroke(new Path2D(symbol.line));
    }
    g.restore();
  }
  return read(g);
}

/** 离图标中心 (x, y) 像素的一点是不是在卡片上。图片四周有留白，不能算 */
export const onCards = (p: Place, x: number, y: number, open: number, size: number) => cardAt(x / size / CARD, y / size / CARD, Math.min(CARDS, p.event!.types.length), open) >= 0;

/** 聚合点：外圈按牌色占比分段，中间是家数 */
function drawCluster(counts: [Kind, number][], total: number): ImageData {
  const size = total < 10 ? 36 : total < 40 ? 42 : 50;
  const pad = 5;
  const g = canvas(size + pad * 2, size + pad * 2);
  const c = pad + size / 2;
  g.shadowColor = 'rgb(10 16 22 / .28)';
  g.shadowBlur = 6 * RATIO;
  g.shadowOffsetY = 1.5 * RATIO;
  g.beginPath();
  g.arc(c, c, size / 2, 0, Math.PI * 2);
  g.fillStyle = '#fff';
  g.fill();
  g.shadowColor = 'transparent';
  g.lineWidth = 5;
  let from = -Math.PI / 2;
  for (const [kind, n] of counts) {
    if (!n) continue;
    const to = from + (n / total) * Math.PI * 2;
    g.beginPath();
    g.arc(c, c, size / 2 - 4, from, to);
    g.strokeStyle = COLOR[kind];
    g.stroke();
    from = to;
  }
  g.fillStyle = '#171c21';
  g.font = `650 ${size > 40 ? 14 : 13}px ${FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('×' + total, c, c + 0.5, size - 14);
  return read(g);
}

/** 高速路牌：外形照美国的习惯，颜色压低，不用红和绿 */
const SHIELD = {
  light: { fill: '#ffffff', edge: '#8c98a3', ink: '#46515b', interstate: '#5b7590', interstateInk: '#ffffff' },
  dark: { fill: '#333d46', edge: '#74818d', ink: '#d5dce2', interstate: '#3d5670', interstateInk: '#e8eef4' },
};
const SPOT = { light: '#5f7488', dark: '#8facc7' };
const PLANE = 'M12.868 2.504l3.712 6.496h3.42a3 3 0 0 1 0 6h-3.42l-3.712 6.496a1 1 0 0 1 -.868 .504h-3a1 1 0 0 1 -.962 -1.275l1.636 -5.725h-2.26l-1.707 1.707a1 1 0 0 1 -.707 .293h-3a1 1 0 0 1 -.894 -1.447l1.776 -3.553l-1.776 -3.553a1 1 0 0 1 .894 -1.447h3a1 1 0 0 1 .707 .293l1.707 1.707h2.26l-1.636 -5.725a1 1 0 0 1 .962 -1.275h3a1 1 0 0 1 .868 .504';

function drawShield(theme: 'light' | 'dark', network: string, ref: string): ImageData {
  const c = SHIELD[theme];
  const inter = network === 'us-interstate';
  const county = network === 'county';
  const w = (ref.length > 2 ? 25 : 20) + (inter ? 1 : 0);
  const h = county ? 15 : 20;
  const g = canvas(w + 2, h + 2);
  g.translate(1, 1);
  g.beginPath();
  if (county) g.roundRect(0, 0, w, h, 3);
  else if (network === 'us-state') {
    // 加州州道的铲形
    g.moveTo(w / 2, 0);
    g.bezierCurveTo(w * 0.78, h * 0.12, w, h * 0.42, w, h * 0.72);
    g.quadraticCurveTo(w, h, w * 0.8, h);
    g.lineTo(w * 0.2, h);
    g.quadraticCurveTo(0, h, 0, h * 0.72);
    g.bezierCurveTo(0, h * 0.42, w * 0.22, h * 0.12, w / 2, 0);
  } else {
    g.moveTo(w * 0.16, 0);
    g.quadraticCurveTo(w * 0.33, h * 0.1, w / 2, h * 0.03);
    g.quadraticCurveTo(w * 0.67, h * 0.1, w * 0.84, 0);
    g.lineTo(w * 0.97, h * 0.2);
    g.bezierCurveTo(w * 1.06, h * 0.62, w * 0.84, h * 0.86, w / 2, h);
    g.bezierCurveTo(w * 0.16, h * 0.86, w * -0.06, h * 0.62, w * 0.03, h * 0.2);
  }
  g.closePath();
  g.fillStyle = inter ? c.interstate : c.fill;
  g.fill();
  g.lineWidth = 1;
  g.strokeStyle = inter ? c.interstateInk : c.edge;
  g.stroke();
  g.fillStyle = inter ? c.interstateInk : c.ink;
  g.font = `650 10.5px ${FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(ref, w / 2, h / 2 + (network === 'us-state' ? 2 : 0.5), w - 5);
  return read(g);
}

function drawSpot(theme: 'light' | 'dark', what: string): ImageData {
  const g = canvas(16, 16);
  g.fillStyle = g.strokeStyle = SPOT[theme];
  if (what === 'plane') {
    g.translate(8, 8);
    g.rotate(-Math.PI / 2);
    g.scale(0.62, 0.62);
    g.translate(-12, -12);
    g.fill(new Path2D(PLANE), 'nonzero');
    return read(g);
  }
  g.lineWidth = 1.5;
  g.beginPath();
  g.ellipse(8, 8, 6.5, 4.5, 0, 0, Math.PI * 2);
  g.stroke();
  g.beginPath();
  g.ellipse(8, 8, 2.6, 1.5, 0, 0, Math.PI * 2);
  g.fill();
  return read(g);
}

export function drawImage(id: string): ImageData | null {
  const [type, ...a] = id.split('|');
  if (type === 'cards') return drawCards(a[0]!.split(',') as Kind[], a[1] === '1', a[2]!.split(',') as EventType[], Number(a[3]) / FRAMES);
  if (type === 'pin') return drawPin(a[0] as Kind, a[1] ?? '', a[2] === '1', a[3] === '1', a[4] === '1');
  if (type === 'cluster') {
    const [red = 0, yellow = 0, green = 0, total = 0] = a.map(Number);
    return drawCluster([['closure', red], ['conditional_pass', yellow], ['pass', green], ['unknown', total - red - yellow - green]], total);
  }
  if (type === 'shield') return drawShield(a[0] === 'dark' ? 'dark' : 'light', a[1] ?? '', a[2] ?? '');
  if (type === 'spot') return drawSpot(a[0] === 'dark' ? 'dark' : 'light', a[1] ?? '');
  return null;
}
