import type { AddressResult, AddressStatus, Health, ImportResult, Lookup, Meta, NamesResult, RecentResponse, Suggestion, VisitedPlace } from './types';
import { t } from './lang';
import { serverText } from './server-text';

/** 部署在网上的版本（见 vercel.json），不是在自己电脑上运行的 */
export const HOSTED = import.meta.env.VITE_HOSTED === '1';

/** 这份网页需要的服务版本，和 server.py 里的 API_VERSION 一起改 */
export const API_VERSION = 2;

async function request<T>(path: string, body?: string): Promise<T> {
  let r: Response;
  try {
    r = await fetch(path, body === undefined ? undefined : { method: 'POST', headers: { 'X-Health-Map': '1', 'Content-Type': 'application/json' }, body });
  } catch {
    throw new Error(HOSTED ? t('连不上服务器，请检查网络后再试。', 'Cannot reach the server. Check your connection and try again.') : t('本机服务没有响应，请确认 server.py 还在运行。', 'The local server is not responding. Check that server.py is still running.'));
  }
  const data = await r.json().catch(() => null);
  if (!HOSTED && r.status === 404 && (path === '/api/places' || path === '/api/geocode')) throw new Error(t('server.py 还是旧版，请重启后再试。', 'server.py is an old version. Restart it and try again.'));
  if (!r.ok || data === null) throw new Error(data?.error ? serverText(data.error) : r.status === 429 ? t('操作太频繁，请过十分钟再试。', 'Too many requests. Please try again in ten minutes.') : t('请求失败', 'Request failed'));
  return data as T;
}

export const getMeta = () => request<Meta>('/api/meta');
/** 带上版本，升级后就不会拿到 CDN 里旧格式的名单 */
export const getRecent = (county: string, fresh: boolean, all: boolean) => request<RecentResponse>(`/api/recent?county=${county}&v=${API_VERSION}${all ? '&all=1' : ''}${fresh ? '&fresh=1' : ''}`);
export const getVisited = () => request<ImportResult>('/api/visited');
/** id：用户从候选里选定的登记门店 */
export const lookupPlace = (p: VisitedPlace, id = '') => request<Lookup>('/api/lookup', JSON.stringify({ name: p.name, city: p.city, street: p.street, id }));

/** 只发 place ID，不含时间、次数和坐标。ask：可以问 Google；否则只看服务器已有的 */
export const getNames = (ids: string[], ask: boolean) => request<NamesResult>('/api/places', JSON.stringify({ ids, resolve: ask }));

/** 用 POST：地址不进网址，也就不进浏览器历史和服务器日志 */
export const findAddress = (address: string, key = '') => request<AddressResult>('/api/geocode', JSON.stringify({ address, key }));
export const suggestAddress = (text: string) => request<{ status: AddressStatus; items: Suggestion[] }>('/api/suggest', JSON.stringify({ text }));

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
