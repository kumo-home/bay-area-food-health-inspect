import { pack } from './timeline';
import type { Health, ImportResult, Lookup, Meta, RecentResponse, VisitedPlace } from './types';

/** 部署在网上的版本（见 deploy/bundle.py），不是在自己电脑上运行的 */
export const HOSTED = import.meta.env.VITE_HOSTED === '1';

async function request<T>(path: string, body?: BodyInit): Promise<T> {
  let r: Response;
  try {
    r = await fetch(path, body === undefined ? undefined : { method: 'POST', headers: { 'X-Health-Map': '1', 'Content-Type': body instanceof Blob && body.type === 'application/gzip' ? body.type : 'application/json' }, body });
  } catch {
    throw new Error(HOSTED ? '连不上服务器，请检查网络后再试。' : '本机服务没有响应，请确认 server.py 还在运行。');
  }
  const data = await r.json().catch(() => null);
  if (!r.ok || data === null) throw new Error(data?.error ?? (r.status === 429 ? '操作太频繁，请过十分钟再试。' : r.status === 413 ? '文件超过了上传上限。' : '请求失败'));
  return data as T;
}

export const getMeta = () => request<Meta>('/api/meta');
export const getRecent = (county: string, fresh: boolean, all: boolean) => request<RecentResponse>(`/api/recent?county=${county}${all ? '&all=1' : ''}${fresh ? '&fresh=1' : ''}`);
export const getVisited = () => request<ImportResult>('/api/visited');
/** id：用户从候选里选定的登记门店 */
export const lookupPlace = (p: VisitedPlace, id = '') => request<Lookup>('/api/lookup', JSON.stringify({ name: p.name, city: p.city, street: p.street, id }));

export function importTimeline(body: BodyInit, opts: { minMinutes: number; nearWork: number; resolve: boolean }) {
  const q = new URLSearchParams({ min_minutes: String(opts.minMinutes), near_work: String(opts.nearWork), resolve: opts.resolve ? '1' : '0' });
  return request<ImportResult>(`/api/timeline?${q}`, body);
}

const healthCache = new Map<string, Promise<Health>>();

/** 检查明细。鼠标停在店上就会预取，点开时通常已经在缓存里 */
export function getHealth(id: string): Promise<Health> {
  let hit = healthCache.get(id);
  if (!hit) {
    hit = request<Health>(`/api/health?id=${encodeURIComponent(id)}`);
    healthCache.set(id, hit);
    const drop = () => healthCache.delete(id);
    // 失败或来源暂时连不上的结果不留，下次重试
    hit.then((h) => { if (h.status !== 'ok') drop(); }, drop);
  }
  return hit;
}

/** 时间线文件 -> 上传给服务的内容。旧版 Takeout 每月一个文件，合并成一个 */
export async function readTimeline(files: File[]): Promise<Blob> {
  if (files.length === 1) return HOSTED ? pack(files[0]!) : files[0]!;
  const all = await Promise.all(files.map(async (f) => JSON.parse(await f.text())));
  if (!all.every((d) => Array.isArray(d?.timelineObjects))) throw new Error('一次选多个文件只支持旧版 Takeout 的月份文件。');
  const merged = new Blob([JSON.stringify({ timelineObjects: all.flatMap((d) => d.timelineObjects) })]);
  return HOSTED ? pack(merged) : merged;
}
