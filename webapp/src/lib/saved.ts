/** Google 地图的收藏列表（Takeout 导出的 zip，或解压出来的 CSV）在浏览器里解析，不外发也不保存。
 *  每个列表一个 CSV，一行只有店名、备注和链接，没有地址和坐标。备注和标签不读。 */
import { t } from './lang';
import { inBay, type Stay } from './timeline';

type Row = Record<string, any>;

export interface SavedPlace { id: string; name: string; address: string; lat: number | null; lng: number | null }
/** 一个列表。away 是湾区以外的地点数，不列出来 */
export interface SavedList { name: string; places: SavedPlace[]; away: number }

/** 解压后一个文件最大多少，防止坏掉的 zip 把页面撑爆 */
const MAX_ENTRY = 20 * 1024 * 1024;
const MAX_ENTRIES = 5000;

// ---------- 链接里的编号 ----------

const ORDER = [[0, 1, 3, 2], [0, 2, 3, 1], [3, 2, 0, 1], [3, 1, 0, 2]];
const FLIP = [1, 0, 0, 3];

/** 编号的前一半是 S2 格子，换算成经纬度。Google 没有公开说明，实测约七成在 1 公里以内，最远偏 8 公里 */
export function cellPoint(cell: bigint): [lat: number, lng: number] {
  const face = Number(cell >> 61n);
  let turn = face & 1;
  let i = 0;
  let j = 0;
  for (let k = 0; k < 30; k++) {
    const at = Number((cell >> BigInt(59 - 2 * k)) & 3n);
    const ij = ORDER[turn]![at]!;
    i = i * 2 + (ij >> 1);
    j = j * 2 + (ij & 1);
    turn ^= FLIP[at]!;
  }
  const side = (n: number) => {
    const s = (n + 0.5) / 2 ** 30;
    return s >= 0.5 ? (4 * s * s - 1) / 3 : (1 - 4 * (1 - s) ** 2) / 3;
  };
  const u = side(i);
  const v = side(j);
  const [x, y, z] = ([[1, u, v], [-u, 1, v], [-u, -v, 1], [-1, -v, -u], [v, -1, -u], [v, u, -1]] as const)[face] ?? [1, 0, 0];
  const degrees = 180 / Math.PI;
  return [Math.atan2(z, Math.hypot(x, y)) * degrees, Math.atan2(y, x) * degrees];
}

/** 两段编号拼成 place ID，和时间线里的是同一种，所以两边选过的店可以共用 */
export function placeId(cell: bigint, cid: bigint): string {
  const b = new DataView(new ArrayBuffer(20));
  b.setUint32(0, 0x0a120900);
  b.setBigUint64(3, cell, true);
  b.setUint8(11, 0x11);
  b.setBigUint64(12, cid, true);
  return btoa(String.fromCharCode(...new Uint8Array(b.buffer))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

const MAPS = /^https?:\/\/(?:www\.|maps\.)?google\.[a-z.]{2,6}\/maps\b/i;
const isPlace = (url: string) => MAPS.test(url) && /\/place\/|[?&]cid=/.test(url);

function fromLink(url: string, name: string): SavedPlace | null {
  if (!isPlace(url)) return null;
  const codes = /!1s0x([\da-f]{1,16}):0x([\da-f]{1,16})/i.exec(url);
  let title = name.trim();
  if (!title) {
    try { title = decodeURIComponent((/\/place\/([^/?]+)/.exec(url)?.[1] ?? '').replaceAll('+', ' ')); } catch { /* 链接坏了，下面会跳过 */ }
  }
  if (!title) return null;
  if (!codes) return { id: `saved:${title}`, name: title, address: '', lat: null, lng: null };
  const cell = BigInt(`0x${codes[1]}`);
  const [lat, lng] = cell ? cellPoint(cell) : [null, null];
  return { id: placeId(cell, BigInt(`0x${codes[2]}`)), name: title, address: '', lat, lng };
}

// ---------- 文件 ----------

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const src = text.replace(/^\ufeff/, '');
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (src[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      rows.push([...row, cell]);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows;
}

/** 表头会跟着账号的语言变，所以不看表头：哪一格是地图链接，哪一行就是一个地点，第一格是店名 */
const fromCsv = (text: string): SavedPlace[] => parseCsv(text).flatMap((row) => {
  const at = row.findIndex(isPlace);
  return (at >= 0 && fromLink(row[at]!, at ? row[0]! : '')) || [];
});

/** 星标地点在另一个文件里（GeoJSON），自带地址和坐标。字段按 Google 的说明写，还没见过真实文件 */
function fromGeo(data: Row): SavedPlace[] {
  return (data.features as Row[]).flatMap((f) => {
    const p: Row = f?.properties ?? {};
    const at: Row = (Array.isArray(p.location) ? p.location[0] : p.location) ?? {};
    const name = String(at.name ?? p.Title ?? '').trim();
    if (!name) return [];
    const link = fromLink(String(p.google_maps_url ?? ''), name);
    const [lng, lat] = Array.isArray(f.geometry?.coordinates) ? f.geometry.coordinates.map(Number) : [0, 0];
    const known = Number.isFinite(lat) && Number.isFinite(lng) && !!(lat || lng); // 不知道位置时两个都是 0
    return [{ id: link?.id ?? `saved:${name}`, name, address: String(at.address ?? '').replaceAll('\n', ', '), lat: known ? lat : link?.lat ?? null, lng: known ? lng : link?.lng ?? null }];
  });
}

/** Google 文件名和地图里显示的列表名不一样的几个 */
const KNOWN: Record<string, () => string> = {
  'default list': () => t('已保存的地点（Saved places）', 'Saved places'),
  'favorite places': () => t('喜爱的地点（Favorites）', 'Favorites'),
  'want to go': () => t('想去的地点（Want to go）', 'Want to go'),
  'saved places': () => t('加星标的地点（Starred places）', 'Starred places'),
};
const listName = (path: string) => {
  const name = path.split('/').at(-1)!.replace(/\.(csv|json)$/i, '');
  return KNOWN[name.toLowerCase()]?.() ?? name;
};

/** 湾区以外的只记个数。没有位置的留下，按店名找 */
function toList(name: string, all: SavedPlace[]): SavedList | null {
  if (!all.length) return null;
  const unique = [...new Map(all.map((p) => [p.id, p])).values()];
  const places = unique.filter((p) => p.lat === null || p.lng === null || inBay(p.lat, p.lng, 0.08));
  return { name, places, away: unique.length - places.length };
}

function readText(path: string, text: string): SavedList | null {
  if (!/\.json$/i.test(path)) return toList(listName(path), fromCsv(text));
  try {
    const data = JSON.parse(text);
    return isGeo(data) ? toList(listName(path), fromGeo(data)) : null;
  } catch {
    return null;
  }
}
const isGeo = (data: any) => data?.type === 'FeatureCollection' && Array.isArray(data.features) && data.features.some((f: Row) => MAPS.test(String(f?.properties?.google_maps_url ?? '')) || f?.properties?.location?.name);

interface Packed { path: string; method: number; size: number; packed: number; at: number }

/** 只看目录，挑出 CSV 和 JSON，别的不解压 */
function directoryOf(b: DataView, bytes: Uint8Array): Packed[] {
  let end = b.byteLength - 22;
  const stop = Math.max(0, end - 65_536);
  while (end >= stop && b.getUint32(end, true) !== 0x06054b50) end--;
  if (end < stop) throw broken();
  const out: Packed[] = [];
  const total = b.getUint16(end + 10, true);
  let p = b.getUint32(end + 16, true);
  if (total > MAX_ENTRIES) throw new Error(t('zip 里的文件太多了，请在 Takeout 里只勾“已保存 / Saved”。', 'The zip has too many files. Tick only “Saved” in Takeout.'));
  for (let n = 0; n < total; n++) {
    if (b.getUint32(p, true) !== 0x02014b50) throw broken();
    const [name, extra, comment] = [28, 30, 32].map((o) => b.getUint16(p + o, true)) as [number, number, number];
    out.push({ path: new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + name)), method: b.getUint16(p + 10, true), packed: b.getUint32(p + 20, true), size: b.getUint32(p + 24, true), at: b.getUint32(p + 42, true) });
    p += 46 + name + extra + comment;
  }
  return out.filter((f) => /\.csv$/i.test(f.path) || /\.json$/i.test(f.path));
}
const broken = () => new Error(t('这个 zip 打不开，请重新下载，或解压后选里面的 CSV。', 'This zip cannot be opened. Download it again, or unzip it and choose the CSV files.'));

async function unzip(file: Blob): Promise<{ path: string; text: string }[]> {
  const buffer = await file.arrayBuffer();
  const b = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const out: { path: string; text: string }[] = [];
  try {
    for (const f of directoryOf(b, bytes)) {
      if (f.size > MAX_ENTRY) continue;
      if (b.getUint32(f.at, true) !== 0x04034b50) throw broken();
      const start = f.at + 30 + b.getUint16(f.at + 26, true) + b.getUint16(f.at + 28, true);
      const data = bytes.subarray(start, start + f.packed);
      if (f.method === 0) out.push({ path: f.path, text: new TextDecoder().decode(data) });
      else if (f.method === 8) out.push({ path: f.path, text: await inflate(data) });
    }
  } catch (e) {
    throw e instanceof RangeError || e instanceof TypeError ? broken() : e;
  }
  return out;
}

/** 文件头写的大小可能是假的，边解压边数 */
async function inflate(data: Uint8Array<ArrayBuffer>): Promise<string> {
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  for (let r = await reader.read(); !r.done; r = await reader.read()) {
    size += r.value.byteLength;
    if (size > MAX_ENTRY) throw broken();
    text += decoder.decode(r.value, { stream: true });
  }
  return text + decoder.decode();
}

/** 看文件开头认是不是收藏：zip、CSV，或星标地点的 GeoJSON。一个都不是就返回 null，当时间线读 */
export async function readSaved(files: File[]): Promise<SavedList[] | null> {
  const lists: SavedList[] = [];
  let other = 0;
  let seen = 0;
  for (const f of files) {
    const head = new Uint8Array(await f.slice(0, 2048).arrayBuffer());
    if (head[0] === 0x1f && head[1] === 0x8b) throw new Error(t('这是 tgz 压缩包，请在 Takeout 里选 .zip，或解压后选里面的 CSV。', 'This is a tgz archive. Choose .zip in Takeout, or unpack it and choose the CSV files.'));
    const start = new TextDecoder().decode(head).replace(/^\ufeff/, '').trimStart();
    const zip = head[0] === 0x50 && head[1] === 0x4b;
    const csv = /\.csv$/i.test(f.name) || !/^[[{]/.test(start) && /google\.[a-z.]+\/maps\/place\//i.test(start);
    if (!zip && !csv && !/"FeatureCollection"/.test(start)) { other++; continue; }
    seen++;
    if (f.size > MAX_ZIP) throw new Error(t('文件太大了，请在 Takeout 里只勾“已保存 / Saved”。', 'The file is too large. Tick only “Saved” in Takeout.'));
    const texts = zip ? await unzip(f) : [{ path: /\.\w+$/.test(f.name) ? f.name : `${f.name}.csv`, text: await f.text() }];
    for (const { path, text } of texts) lists.push(...[readText(path, text)].filter((x) => x !== null));
  }
  if (!seen) return null;
  if (lists.length && other) throw new Error(t('时间线和收藏列表请分开导入。', 'Import the timeline and the saved lists separately.'));
  if (lists.length) return lists;
  throw new Error(t('里面没有找到收藏的地点。请选 Takeout 里“已保存 / Saved”导出的 zip 或 CSV。', 'No saved places were found. Choose the zip or CSV exported from “Saved” in Takeout.'));
}
const MAX_ZIP = 200 * 1024 * 1024;

/** 选中的列表合在一起，同一家店只算一次 */
export function savedStays(lists: SavedList[]): Stay[] {
  const all = new Map(lists.flatMap((l) => l.places).map((p) => [p.id, p]));
  return [...all.values()].map((p) => ({ id: p.id, lat: p.lat, lng: p.lng, name: '', address: p.address, visits: 0, last: 0, times: [], saved: p.name }));
}
