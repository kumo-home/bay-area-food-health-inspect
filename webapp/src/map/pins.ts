import type { Kind, Place } from '../lib/types';

export const COLOR: Record<Kind, string> = { closure: '#cf3a2f', conditional_pass: '#f4bb24', pass: '#1b7d4b', unknown: '#7c858f' };
const INK: Record<Kind, string> = { closure: '#fff', conditional_pass: '#2b2100', pass: '#fff', unknown: '#fff' };
const RATIO = 2;
const FONT = '"Instrument Sans Variable", system-ui, sans-serif';

export const pinId = (p: Place) => ['pin', p.kind, p.badge, p.passedOn ? 1 : 0, p.past ? 1 : 0, p.guess ? 1 : 0].join('|');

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
  } else {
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
  return read(g);
}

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
  g.fillText(String(total), c, c + 0.5);
  return read(g);
}

export function drawImage(id: string): ImageData | null {
  const [type, ...a] = id.split('|');
  if (type === 'pin') return drawPin(a[0] as Kind, a[1] ?? '', a[2] === '1', a[3] === '1', a[4] === '1');
  if (type === 'cluster') {
    const [red = 0, yellow = 0, green = 0, total = 0] = a.map(Number);
    return drawCluster([['closure', red], ['conditional_pass', yellow], ['pass', green], ['unknown', total - red - yellow - green]], total);
  }
  return null;
}
