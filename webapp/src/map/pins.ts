import * as region from '#region';
import { cardAt, cardKinds, CARDS, EVENT_ICONS, fanAngle, fanPivot } from '../lib/events';
import { type GroupLook, groupLook } from '../lib/groups';
import type { EventType, Kind, Place, Tone } from '../lib/types';
import type { Spot } from './landmarks';

export const COLOR: Record<Tone, string> = {
  closure: '#cf3a2f', conditional_pass: '#f4bb24', unsatisfactory: '#dd6b20', noted: '#f4bb24', pass: '#1b7d4b', unknown: '#616c77',
  // Ratings, further apart than the county's own greens so they can be told apart on the map
  excellent: '#0b5233', good: '#74c69d', okay: '#f7c325', improve: '#dd6b20', none: '#616c77',
};
const INK: Record<Tone, string> = {
  closure: '#fff', conditional_pass: '#2b2100', unsatisfactory: '#fff', noted: '#2b2100', pass: '#fff', unknown: '#fff',
  excellent: '#fff', good: '#0c2b1c', okay: '#2b1f00', improve: '#241200', none: '#fff',
};

export const toneOf = (p: Place): Tone => p.sign ?? p.kind;
/** Ring of a group circle, in this order. The rest is gray. */
export const RING: Tone[] = region.rated ? ['closure', 'unsatisfactory', 'noted', 'improve', 'okay', 'good', 'excellent', 'pass'] : ['closure', 'conditional_pass', 'pass'];
/** The part of the ring a place counts for: green once passed, gray when too old to tell */
export const ringTone = (p: Place): Tone => (p.passedOn ? 'pass' : p.old ? 'unknown' : toneOf(p));
/** warn: some place inside has a warning ring of its own */
export const clusterId = (counts: number[], total: number, warn = false) => ['cluster', ...counts, total, ...(warn ? ['!'] : [])].join('|');
/** A place with several permits looks like a group with its own symbol instead of a number. */
const groupId = (p: Place) => ['place', ...RING.map((tone) => p.members!.filter((m) => ringTone(m) === tone).length), p.members!.length, p.alert ? '!' : '', groupLook(p.group!)].join('|');
const RATIO = 2;
const FONT = '"Instrument Sans Variable", system-ui, sans-serif';

/** "frame" is the card expansion index; used only in event view */
export const pinId = (p: Place, frame = 0): string => (p.group && p.members?.length && !p.event ? groupId(p) : (p.event ? ['cards', cardKinds(p.event), p.passedOn || p.old ? 1 : 0, p.event.types.slice(0, CARDS), frame] : ['pin', toneOf(p), p.badge, p.passedOn ? 1 : 0, p.past ? 1 : 0, p.guess ? 1 : 0, ...(p.alert ? [1] : [])]).join('|'));

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = Math.ceil(w * RATIO);
  c.height = Math.ceil(h * RATIO);
  const g = c.getContext('2d')!;
  g.scale(RATIO, RATIO);
  return g;
}

const read = (g: CanvasRenderingContext2D) => g.getImageData(0, 0, g.canvas.width, g.canvas.height);

/** Beyond color, differentiate by shape and symbol: shutdown is □ ✕, yellow placard is !, pass is ✓ */
function drawPin(kind: Tone, badge: string, done: boolean, past: boolean, guess: boolean, alert: boolean): ImageData {
  const h = 26;
  const w = badge.length > 2 ? 18 + badge.length * 6 : h;
  const pad = alert ? 9 : 6;
  const g = canvas(w + pad * 2, h + pad * 2);
  const box = (grow: number, r: number) => {
    g.beginPath();
    g.roundRect(pad - grow, pad - grow, w + grow * 2, h + grow * 2, r + grow);
  };
  const r = kind === 'closure' ? 7 : h / 2;
  g.shadowColor = 'rgb(10 16 22 / .32)';
  g.shadowBlur = 5 * RATIO;
  g.shadowOffsetY = 1.5 * RATIO;
  box(alert ? 3 : 1, r);
  g.fillStyle = alert ? COLOR.closure : done ? COLOR.pass : past ? COLOR.conditional_pass : '#fff';
  g.fill();
  g.shadowColor = 'transparent';
  if (alert) {
    box(0.8, r);
    g.fillStyle = '#fff';
    g.fill();
  }
  if (done || past) {
    box(-1.5, r);
    g.fillStyle = '#fff';
    g.fill();
  }
  box(done || past ? -3 : -1, r);
  g.fillStyle = guess ? '#fff' : COLOR[kind];
  // Passed restaurants: lighter background, outer ring green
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

function drawGlyph(g: CanvasRenderingContext2D, kind: Tone, cx: number, cy: number, ink: string) {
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
  } else if (kind === 'conditional_pass' || kind === 'unsatisfactory' || kind === 'noted') {
    g.moveTo(cx, cy - 5); g.lineTo(cx, cy + 1);
    g.moveTo(cx, cy + 5); g.lineTo(cx, cy + 5.01);
  } else {
    g.lineWidth = 2;
    g.moveTo(cx - 3.5, cy); g.lineTo(cx + 3.5, cy);
  }
  g.stroke();
}

/** Animate expansion in chunks. Each chunk is a single image. Keep drawn images. */
export const FRAMES = 14;
export const CARD = 28;

/** Icon in event view: one card per issue type, like a placard unfolded. Each card uses the color from
 * the inspection that found it. Historical events are semi-transparent with dashed borders. Matches
 * Cards in ui.tsx. Canvas centers on the center of the frontmost issue (not rotated), so icons don't
 * shift when expanded. */
function drawCards(kinds: Kind[], done: boolean, types: EventType[], open: number): ImageData {
  const n = types.length;
  const drop = CARD * fanPivot(open);
  const angles = types.map((_, back) => (fanAngle(back, n, open) * Math.PI) / 180);
  // After rotating to all four corners, how far can any corner be from the center?
  const half = CARD / 2;
  let w = 0;
  let h = 0;
  for (const a of angles) for (const x of [-half, half]) for (const y of [-half - drop, half - drop]) {
    w = Math.max(w, Math.abs(x * Math.cos(a) - y * Math.sin(a)));
    h = Math.max(h, Math.abs(x * Math.sin(a) + y * Math.cos(a) + drop));
  }
  const pad = 3; // Less whitespace below icons so text appears closer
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
      // Don't carry over the card details, or the symbols will overlap.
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

/** Is a point one pixel from the icon center (x, y) within the card? There's padding around the image,
 * so it doesn't count. */
export const onCards = (p: Place, x: number, y: number, open: number, size: number) => cardAt(x / size / CARD, y / size / CARD, Math.min(CARDS, p.event!.types.length), open) >= 0;

/** Aggregate point: outer ring segments by placard color ratio, center shows restaurant count */
function drawCluster(counts: [Tone, number][], total: number, warn: boolean, look?: GroupLook): ImageData {
  const size = look && total < 40 ? 36 : total < 10 ? 36 : total < 40 ? 42 : region.rated && total > 999 ? 58 : 50;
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
  if (look) {
    g.save();
    const scale = size > 40 ? 0.85 : 0.68;
    g.translate(c - 12 * scale, c - 12 * scale);
    g.scale(scale, scale);
    g.lineWidth = 2.2;
    g.lineCap = g.lineJoin = 'round';
    g.strokeStyle = '#171c21';
    g.stroke(new Path2D(LOOKS[look]));
    g.restore();
  } else g.fillText('×' + total, c, c + 0.5, size - 14);
  if (warn) {
    const at = c + (size / 2 - 2) * Math.SQRT1_2;
    g.beginPath();
    g.arc(at, 2 * c - at, 5.5, 0, Math.PI * 2);
    g.fillStyle = '#fff';
    g.fill();
    g.beginPath();
    g.arc(at, 2 * c - at, 4, 0, Math.PI * 2);
    g.fillStyle = COLOR.closure;
    g.fill();
  }
  return read(g);
}

/** Center of a place with several permits, on a 24 x 24 grid. From Tabler, the same as LOOK in components/ui.tsx. */
const LOOKS: Record<GroupLook, string> = {
  market: 'M4 19a2 2 0 1 0 4 0a2 2 0 1 0 -4 0M15 19a2 2 0 1 0 4 0a2 2 0 1 0 -4 0M17 17h-11v-14h-2M6 5l14 1l-1 7h-13',
  venue: 'M4 12a8 2 0 1 0 16 0a8 2 0 1 0 -16 0M4 12v7c0 .94 2.51 1.785 6 2v-3h4v3c3.435 -.225 6 -1.07 6 -2v-7M15 6h4v-3h-4v7M7 6h4v-3h-4v7',
  office: 'M3 21l18 0M9 8l1 0M9 12l1 0M9 16l1 0M14 8l1 0M14 12l1 0M14 16l1 0M5 21v-16a2 2 0 0 1 2 -2h10a2 2 0 0 1 2 2v16',
  eat: 'M19 3v12h-5c-.023 -3.681 .184 -7.406 5 -12m0 12v6h-1v-3m-10 -14v17m-3 -17v3a3 3 0 1 0 6 0v-3',
};

/** Expressway placard: follow U.S. convention, subdued colors, no red or green */
const SHIELD = {
  light: { fill: '#ffffff', edge: '#8c98a3', ink: '#46515b', interstate: '#5b7590', interstateInk: '#ffffff' },
  dark: { fill: '#333d46', edge: '#74818d', ink: '#d5dce2', interstate: '#3d5670', interstateInk: '#e8eef4' },
};
const SPOT = { light: { ink: '#5f7488', halo: '#f7f8f7' }, dark: { ink: '#8facc7', halo: '#171c21' } };
/** Landmark icons for the base map on a 24 x 24 grid. Most shapes are from Tabler. */
const SPOTS: Record<Spot | 'plane', { fill: string; line?: string }> = {
  plane: { fill: 'M12.868 2.504l3.712 6.496h3.42a3 3 0 0 1 0 6h-3.42l-3.712 6.496a1 1 0 0 1 -.868 .504h-3a1 1 0 0 1 -.962 -1.275l1.636 -5.725h-2.26l-1.707 1.707a1 1 0 0 1 -.707 .293h-3a1 1 0 0 1 -.894 -1.447l1.776 -3.553l-1.776 -3.553a1 1 0 0 1 .894 -1.447h3a1 1 0 0 1 .707 .293l1.707 1.707h2.26l-1.636 -5.725a1 1 0 0 1 .962 -1.275h3a1 1 0 0 1 .868 .504' },
  college: { fill: 'M19 13.431v2.569c0 2.398 -3.205 4 -7 4s-7 -1.602 -7 -4v-2.569l5.886 2.354a3 3 0 0 0 2.011 .078l.217 -.078zm2 -2.955l-8.629 3.452a1 1 0 0 1 -.742 0l-10 -4c-.839 -.335 -.839 -1.521 0 -1.856l10 -4a1 1 0 0 1 .245 -.064l.126 -.008l.126 .008a1 1 0 0 1 .245 .064l10.032 4.013l.108 .055l.099 .068l.088 .076l.075 .082l.035 .044l.073 .115l.052 .115l.034 .102l.025 .135l.006 .058l.002 6.065a1 1 0 0 1 -2 0z' },
  elementary: { fill: 'M14.200 4.400l5.400 5.400l-10.400 10.400l-7.200 1.800l1.800-7.200zM15.700 2.900a2 2 0 0 1 2.800 0l2.600 2.600a2 2 0 0 1 0 2.800l-.500 .500l-5.400-5.400z' },
  middle: { fill: 'M8 5.500a4 4 0 0 1 8 0a6 6 0 0 1 3 5.200V20a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-9.300a6 6 0 0 1 3-5.200zM10 4.900h4a2 2 0 0 0-4 0zM7.500 12.500v1.800h3v2h3v-2h3v-1.800z', line: 'M2.600 14v5.500M21.400 14v5.500' },
  high: { fill: 'M11 1h7v4h-5v2l5 3.5h4V22h-7.500v-5h-5v5H2V10.500h4L11 7zM12 10a1.8 1.8 0 1 0 0 3.600a1.8 1.8 0 1 0 0-3.600z' },
  school: { fill: 'M3 3h18a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM6 7v2h12V7zM6 11v2h7v-2z', line: 'M8.500 18l-2 4M15.500 18l2 4' },
  park: { fill: 'M9.824 16a3 3 0 0 1 -2.743 -3.69a3 3 0 0 1 .304 -4.833a3 3 0 0 1 4.615 -3.707a3 3 0 0 1 4.614 3.707a3 3 0 0 1 .305 4.833a3 3 0 0 1 -2.919 3.695z', line: 'M12 21.5v-7' },
  sight: { fill: 'M15 3a2 2 0 0 1 1.995 1.85l.005 .15a1 1 0 0 0 .883 .993l.117 .007h1a3 3 0 0 1 2.995 2.824l.005 .176v9a3 3 0 0 1 -2.824 2.995l-.176 .005h-14a3 3 0 0 1 -2.995 -2.824l-.005 -.176v-9a3 3 0 0 1 2.824 -2.995l.176 -.005h1a1 1 0 0 0 1 -1a2 2 0 0 1 1.85 -1.995l.15 -.005h6zm-3 7a3 3 0 0 0 -2.985 2.698l-.011 .152l-.004 .15l.004 .15a3 3 0 1 0 2.996 -3.15z' },
  museum: { fill: 'M12 2l9.5 4.500v3.500h-19V6.500z', line: 'M3 20.800h18M5.5 11v9M12 11v9M18.5 11v9' },
  zoo: { fill: 'M12 10c-1.32 0 -1.983 .421 -2.931 1.924l-.244 .398l-.395 .688a50.89 50.89 0 0 0 -.141 .254c-.24 .434 -.571 .753 -1.139 1.142l-.55 .365c-.94 .627 -1.432 1.118 -1.707 1.955c-.124 .338 -.196 .853 -.193 1.28c0 1.687 1.198 2.994 2.8 2.994l.242 -.006c.119 -.006 .234 -.017 .354 -.034l.248 -.043l.132 -.028l.291 -.073l.162 -.045l.57 -.17l.763 -.243l.455 -.136c.53 -.15 .94 -.222 1.283 -.222c.344 0 .753 .073 1.283 .222l.455 .136l.764 .242l.569 .171l.312 .084c.097 .024 .187 .045 .273 .062l.248 .043c.12 .017 .235 .028 .354 .034l.242 .006c1.602 0 2.8 -1.307 2.8 -3c0 -.427 -.073 -.939 -.207 -1.306c-.236 -.724 -.677 -1.223 -1.48 -1.83l-.257 -.19l-.528 -.38c-.642 -.47 -1.003 -.826 -1.253 -1.278l-.27 -.485l-.252 -.432c-1.011 -1.696 -1.618 -2.099 -3.053 -2.099zM19.78 7h-.03c-1.219 .02 -2.35 1.066 -2.908 2.504c-.69 1.775 -.348 3.72 1.075 4.333c.256 .109 .527 .163 .801 .163c1.231 0 2.38 -1.053 2.943 -2.504c.686 -1.774 .34 -3.72 -1.076 -4.332a2.05 2.05 0 0 0 -.804 -.164zM9.025 3c-.112 0 -.185 .002 -.27 .015l-.093 .016c-1.532 .206 -2.397 1.989 -2.108 3.855c.272 1.725 1.462 3.114 2.92 3.114l.187 -.005a1.26 1.26 0 0 0 .084 -.01l.092 -.016c1.533 -.206 2.397 -1.989 2.108 -3.855c-.27 -1.727 -1.46 -3.114 -2.92 -3.114zM14.972 3c-1.459 0 -2.647 1.388 -2.916 3.113c-.29 1.867 .574 3.65 2.174 3.867c.103 .013 .2 .02 .296 .02c1.39 0 2.543 -1.265 2.877 -2.883l.041 -.23c.29 -1.867 -.574 -3.65 -2.174 -3.867a2.154 2.154 0 0 0 -.298 -.02zM4.217 7c-.274 0 -.544 .054 -.797 .161c-1.426 .615 -1.767 2.562 -1.078 4.335c.563 1.451 1.71 2.504 2.941 2.504c.274 0 .544 -.054 .797 -.161c1.426 -.615 1.767 -2.562 1.078 -4.335c-.563 -1.451 -1.71 -2.504 -2.941 -2.504z' },
  ride: { fill: 'M2.5 8a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M9.5 4a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M16.5 8a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M2.5 16a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M16.5 16a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0', line: 'M6 12a6 6 0 1 0 12 0a6 6 0 1 0-12 0M8 22l4-10l4 10' },
  bridge: { fill: 'M6 4h2.5v16H6zM15.5 4H18v16h-2.5z', line: 'M2 16.5h20M2 11.5q3.5-1 5.2-6q4.8 11 9.6 0q1.700 5 5.2 6' },
  station: { fill: 'M8 2h8a4 4 0 0 1 4 4v9a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V6a4 4 0 0 1 4-4zM7 6v4.5h10V6zM8 12.8a1.2 1.2 0 1 0 0 2.4a1.2 1.2 0 1 0 0-2.4zM16 12.8a1.2 1.2 0 1 0 0 2.4a1.2 1.2 0 1 0 0-2.4z', line: 'M8 19l-2 3M16 19l2 3' },
  mall: { fill: 'M5 7.5h14l1.5 12a2 2 0 0 1-2 2.5h-13a2 2 0 0 1-2-2.5z', line: 'M8.5 8V6a3.5 3.5 0 0 1 7 0v2' },
  market: { fill: 'M6 2a1 1 0 0 1 .993 .883l.007 .117v1.068l13.071 .935a1 1 0 0 1 .929 1.024l-.01 .114l-1 7a1 1 0 0 1 -.877 .853l-.113 .006h-12v2h10a3 3 0 1 1 -2.995 3.176l-.005 -.176l.005 -.176c.017 -.288 .074 -.564 .166 -.824h-5.342a3 3 0 1 1 -5.824 1.176l-.005 -.176l.005 -.176a3.002 3.002 0 0 1 1.995 -2.654v-12.17h-1a1 1 0 0 1 -.993 -.883l-.007 -.117a1 1 0 0 1 .883 -.993l.117 -.007h2zm0 16a1 1 0 1 0 0 2a1 1 0 0 0 0 -2m11 0a1 1 0 1 0 0 2a1 1 0 0 0 0 -2' },
  hospital: { fill: 'M10 2l-.117 .007a1 1 0 0 0 -.883 .993v4h-4a1 1 0 0 0 -1 1v4l.007 .117a1 1 0 0 0 .993 .883h4v8a1 1 0 0 0 1 1h4l.117 -.007a1 1 0 0 0 .883 -.993v-8h4a1 1 0 0 0 1 -1v-4l-.007 -.117a1 1 0 0 0 -.993 -.883h-4v-4a1 1 0 0 0 -1 -1h-4z' },
  library: { fill: 'M21.5 5.134a1 1 0 0 1 .493 .748l.007 .118v13a1 1 0 0 1 -1.5 .866a8 8 0 0 0 -7.5 -.266v-15.174a10 10 0 0 1 8.5 .708m-10.5 -.707l.001 15.174a8 8 0 0 0 -7.234 .117l-.327 .18l-.103 .044l-.049 .016l-.11 .026l-.061 .01l-.117 .006h-.042l-.11 -.012l-.077 -.014l-.108 -.032l-.126 -.056l-.095 -.056l-.089 -.067l-.06 -.056l-.073 -.082l-.064 -.089l-.022 -.036l-.032 -.06l-.044 -.103l-.016 -.049l-.026 -.11l-.01 -.061l-.004 -.049l-.002 -13.068a1 1 0 0 1 .5 -.866a10 10 0 0 1 8.5 -.707' },
  hall: { fill: 'M11.2 1h1.6v3a6 6 0 0 1 5.2 6H6a6 6 0 0 1 5.2-6z', line: 'M4 11.5h16M3 20.8h18M6 13v7M10 13v7M14 13v7M18 13v7' },
  church: { fill: 'M11 1h2v2h2v2h-2v2.2l5 4.300v2.5l3 2V22h-7v-3.5a2 2 0 0 0-4 0V22H3v-6l3-2v-2.5l5-4.300V5H9V3h2z' },
  stadium: { fill: 'M8 12a4 2.3 0 1 0 8 0a4 2.3 0 1 0-8 0', line: 'M2.5 12a9.5 6.5 0 1 0 19 0a9.5 6.5 0 1 0-19 0' },
};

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
    // California state highway shield.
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

/** Icons whose inner shapes are holes. */
const CUT = new Set<Spot | 'plane'>(['middle', 'high', 'school', 'station']);

function drawSpot(theme: 'light' | 'dark', what: Spot | 'plane'): ImageData {
  const { fill, line } = SPOTS[what] ?? SPOTS.sight;
  const { ink, halo } = SPOT[theme];
  const g = canvas(20, 20);
  g.translate(10, 10);
  if (what === 'plane') g.rotate(-Math.PI / 2);
  g.scale(0.68, 0.68);
  g.translate(-12, -12);
  g.lineCap = g.lineJoin = 'round';
  // The first pass is a wider outline in the ground color, to lift the icon off roads and buildings.
  for (const outline of [true, false]) {
    g.fillStyle = g.strokeStyle = outline ? halo : ink;
    if (outline) {
      g.lineWidth = 3.6;
      g.stroke(new Path2D(fill));
    }
    if (line) {
      g.lineWidth = outline ? 5.6 : 2.2;
      g.stroke(new Path2D(line));
    }
    g.fill(new Path2D(fill), outline || !CUT.has(what) ? 'nonzero' : 'evenodd');
  }
  return read(g);
}

export function drawImage(id: string): ImageData | null {
  const [type, ...a] = id.split('|');
  if (type === 'cards') return drawCards(a[0]!.split(',') as Kind[], a[1] === '1', a[2]!.split(',') as EventType[], Number(a[3]) / FRAMES);
  if (type === 'pin') return drawPin(a[0] as Tone, a[1] ?? '', a[2] === '1', a[3] === '1', a[4] === '1', a[5] === '1');
  if (type === 'cluster' || type === 'place') {
    const counts = RING.map((tone, i): [Tone, number] => [tone, Number(a[i])]);
    const total = Number(a[RING.length]);
    return drawCluster([...counts, ['unknown', total - counts.reduce((n, [, x]) => n + x, 0)]], total, a[RING.length + 1] === '!', type === 'place' ? a[RING.length + 2] as GroupLook : undefined);
  }
  if (type === 'shield') return drawShield(a[0] === 'dark' ? 'dark' : 'light', a[1] ?? '', a[2] ?? '');
  if (type === 'spot') return drawSpot(a[0] === 'dark' ? 'dark' : 'light', a[1] as Spot);
  return null;
}
