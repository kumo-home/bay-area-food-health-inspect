import type { AddressResult, AddressStatus, Directory, FindResult, Health, ImportResult, Lookup, Meta, NamesResult, RecentResponse, Suggestion, VisitedPlace } from './types';
import { t } from './lang';
import { serverText } from './server-text';

/** 部署在网上的版本（见 vercel.json），不是在自己电脑上运行的 */
export const HOSTED = import.meta.env.VITE_HOSTED === '1';

/** 这份网页需要的服务版本，和 server.py 里的 API_VERSION 一起改 */
export const API_VERSION = 5;

async function request<T>(path: string, body?: string, signal?: AbortSignal): Promise<T> {
  let r: Response;
  try {
    r = await fetch(path, body === undefined ? undefined : { method: 'POST', headers: { 'X-Health-Map': '1', 'Content-Type': 'application/json' }, body, signal });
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
/** id：用户从候选里选定的登记门店。one：用户点开这一家单独查；一次查很多家时不能带，Contra Costa 不允许 */
export const lookupPlace = (p: VisitedPlace, { id = '', one = false, signal }: { id?: string; one?: boolean; signal?: AbortSignal } = {}) => request<Lookup>('/api/lookup', JSON.stringify({ name: p.name, city: p.city, street: p.street, id, one }), signal);

/** 只发 place ID，不含时间、次数和坐标。ask：可以问 Google；否则只看服务器已有的 */
export const getNames = (ids: string[], ask: boolean, signal?: AbortSignal) => request<NamesResult>('/api/places', JSON.stringify({ ids, resolve: ask }), signal);

/** 用 POST：地址不进网址，也就不进浏览器历史和服务器日志 */
export const findAddress = (address: string, key = '') => request<AddressResult>('/api/geocode', JSON.stringify({ address, key }));
export const suggestAddress = (text: string, signal: AbortSignal) => request<{ status: AddressStatus; items: Suggestion[] }>('/api/suggest', JSON.stringify({ text }), signal);

/** 一次查一个县。用 POST，搜索词不进网址 */
export const findPlaces = (text: string, county: string, name = '', signal?: AbortSignal) => request<FindResult>('/api/find', JSON.stringify({ text, county, name }), signal);
/** 店名和地址表，只用来在浏览器里提示 */
export const getDirectory = (county: string) => request<Directory>(`/api/directory?county=${county}`);

// 过了这么久再点开就重新问官方。鼠标悬停也会预取，所以要限制占用的内存。
const HEALTH_TTL = 5 * 60 * 1000;
const HEALTH_LIMIT = 128;
interface Entry { value: Promise<Health>; expires: number; last: Health | null }
const healthCache = new Map<string, Entry>();

/** 上次看到的记录，等新的回来之前先显示 */
export const lastHealth = (id: string) => healthCache.get(id)?.last ?? null;

/** 检查明细。鼠标停在店上就会预取，点开时通常已经在缓存里。point：名单里没有的店，官方没给坐标时按地址估一个 */
export function getHealth(id: string, point = false): Promise<Health> {
  const hit = healthCache.get(id);
  healthCache.delete(id);
  if (hit && hit.expires > Date.now()) {
    healthCache.set(id, hit);
    return hit.value;
  }
  const value = request<Health>(`/api/health?id=${encodeURIComponent(id)}${point ? '&point=1' : ''}`);
  const entry: Entry = { value, expires: Date.now() + HEALTH_TTL, last: hit?.last ?? null };
  healthCache.set(id, entry);
  if (healthCache.size > HEALTH_LIMIT) healthCache.delete(healthCache.keys().next().value!);
  value.then((h) => {
    if (h.status === 'ok') entry.last = h;
    else entry.expires = 0;
    if (h.stale) entry.expires = 0; // 下次点开再试官方
  }, () => { entry.expires = 0; });
  return value;
}
