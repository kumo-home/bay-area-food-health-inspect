import * as region from '#region';
import type { AddressResult, Columns, AddressStatus, Directory, FindResult, Health, ImportResult, Lookup, Meta, NamesResult, RecentResponse, Suggestion, VisitedPlace } from './types';
import { t } from './lang';
import { serverText } from './server-text';
import { unpack } from './columns';
import { API_VERSION, recentPath } from './version';

export { API_VERSION };

/** The online version (see vercel.json) is not running locally. */
export const HOSTED = import.meta.env.VITE_HOSTED === '1';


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

export const getMeta = () => request<Meta>(`/api/meta?region=${region.id}`);
type Times = Pick<RecentResponse, 'since' | 'saved_at' | 'stale' | 'refresh_failed' | 'tag'>;
type Shops = Omit<RecentResponse, Exclude<keyof Times, 'tag'>>;

/** Recent list of one county. have: the list on screen, not downloaded again if it is still current. */
export async function getRecent(county: string, fresh: boolean, all: boolean, have?: RecentResponse): Promise<RecentResponse> {
  const path = recentPath(county) + (all ? '&all=1' : '') + (fresh ? '&fresh=1' : '');
  if (!region.rated) return request(path);
  // Every shop of the county is a big download that rarely changes, so when it was checked comes separately
  // (see split() in server/ratings.py). A failure there only means checking again.
  const list = async () => unpack(await request<Omit<Shops, 'shops'> & { columns: Columns }>(`${path}&part=list`));
  const times = request<Times>(`${path}&part=time`);
  if (fresh) {
    const now = await times;
    return have && have.tag === now.tag ? { ...have, ...now } : pair(await list(), now);
  }
  const [shops, now] = await Promise.all([list(), times.catch(() => null)]);
  return pair(shops, now);
}

/** The CDN keeps the two parts separately, so for a moment they can belong to different lists. */
const pair = (shops: Shops, now: Times | null): RecentResponse =>
  now && now.tag === shops.tag ? { ...shops, ...now } : { ...shops, since: '', saved_at: null, stale: true, refresh_failed: false, ...(now && { since: now.since }) };

export const getVisited = () => request<ImportResult>('/api/visited');
/** id: the restaurant selected by the user from a list. one: view a single restaurant in detail; cannot
 * be used when checking multiple restaurants. Contra Costa does not allow it. */
export const lookupPlace = (p: VisitedPlace, { id = '', one = false, signal }: { id?: string; one?: boolean; signal?: AbortSignal } = {}) => request<Lookup>('/api/lookup', JSON.stringify({ name: p.name, city: p.city, street: p.street, id, one, region: region.id }), signal);

/** Only return place ID; no time, count, or coordinates. Ask Google; otherwise, rely on server data. */
export const getNames = (ids: string[], ask: boolean, signal?: AbortSignal) => request<NamesResult>('/api/places', JSON.stringify({ ids, resolve: ask }), signal);

/** POST: Address doesn't go in URL, so it's not logged in browser history or server logs. */
export const findAddress = (address: string, key = '') => request<AddressResult>('/api/geocode', JSON.stringify({ address, key, region: region.id }));
export const suggestAddress = (text: string, signal: AbortSignal) => request<{ status: AddressStatus; items: Suggestion[] }>('/api/suggest', JSON.stringify({ text, region: region.id }), signal);

/** Check one county at a time. Use POST. Search terms don't go in the URL. */
export const findPlaces = (text: string, county: string, name = '', signal?: AbortSignal) => request<FindResult>('/api/find', JSON.stringify({ text, county, name }), signal);
/** Store name and address table, used only for browser hints */
export const getDirectory = (county: string) => request<Directory>(`/api/directory?county=${county}`);

// Refresh official details after this interval. Bound the cache because hovering also prefetches records.
const HEALTH_TTL = 5 * 60 * 1000;
const HEALTH_LIMIT = 128;
interface Entry { value: Promise<Health>; expires: number; last: Health | null }
const healthCache = new Map<string, Entry>();

/** Show last seen record until a new one arrives */
export const lastHealth = (id: string) => healthCache.get(id)?.last ?? null;

/** Inspection details. Hover to pre-fetch; open usually already in cache. Point: for restaurants not on
 * the list, estimate location from address if official coordinates missing. */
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
    if (h.stale) entry.expires = 0; // Try again later with the official version
  }, () => { entry.expires = 0; });
  return value;
}
