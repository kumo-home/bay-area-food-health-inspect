import type { Health, ImportResult, Lookup, Meta, NamesResult, RecentResponse, VisitedPlace } from './types';

/** 部署在网上的版本（见 vercel.json），不是在自己电脑上运行的 */
export const HOSTED = import.meta.env.VITE_HOSTED === '1';

async function request<T>(path: string, body?: string): Promise<T> {
  let r: Response;
  try {
    r = await fetch(path, body === undefined ? undefined : { method: 'POST', headers: { 'X-Health-Map': '1', 'Content-Type': 'application/json' }, body });
  } catch {
    throw new Error(HOSTED ? '连不上服务器，请检查网络后再试。' : '本机服务没有响应，请确认 server.py 还在运行。');
  }
  const data = await r.json().catch(() => null);
  if (!HOSTED && r.status === 404 && path === '/api/places') throw new Error('server.py 还是旧版，请重启后再试。');
  if (!r.ok || data === null) throw new Error(data?.error ?? (r.status === 429 ? '操作太频繁，请过十分钟再试。' : '请求失败'));
  return data as T;
}

export const getMeta = () => request<Meta>('/api/meta');
export const getRecent = (county: string, fresh: boolean, all: boolean) => request<RecentResponse>(`/api/recent?county=${county}${all ? '&all=1' : ''}${fresh ? '&fresh=1' : ''}`);
export const getVisited = () => request<ImportResult>('/api/visited');
/** id：用户从候选里选定的登记门店 */
export const lookupPlace = (p: VisitedPlace, id = '') => request<Lookup>('/api/lookup', JSON.stringify({ name: p.name, city: p.city, street: p.street, id }));

/** 只发 place ID，不含时间、次数和坐标。ask：可以问 Google；否则只看服务器已有的 */
export const getNames = (ids: string[], ask: boolean) => request<NamesResult>('/api/places', JSON.stringify({ ids, resolve: ask }));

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
