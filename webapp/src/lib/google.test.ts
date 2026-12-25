import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askNames, cleanKey, isFood } from './google';
import python from '../../../tools/timeline-restaurants/timeline_restaurants.py?raw';
import source from './google.ts?raw';

const KEY = `AIza${'x'.repeat(35)}`;
const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const refused = (status: number, reason: string) => answer(status, { error: { details: [{ reason }] } });
const fetcher = vi.fn<typeof fetch>();
beforeEach(() => { fetcher.mockReset(); vi.stubGlobal('fetch', fetcher); vi.stubGlobal('location', { origin: 'https://example.com' }); });
afterEach(() => vi.unstubAllGlobals());

describe('用自己的 key 查店名', () => {
  it('直接问 Google：key 在请求头里，不进网址', async () => {
    fetcher.mockImplementation(async () => answer(200, { displayName: { text: 'Noodle' }, formattedAddress: '1 Main St', primaryType: 'chinese_restaurant' }));
    expect(await askNames(['A'], KEY)).toEqual({ names: { A: { name: 'Noodle', address: '1 Main St', food: true } }, errors: 0, note: undefined });
    const [url, init] = fetcher.mock.calls[0]!;
    expect(String(url)).toBe('https://places.googleapis.com/v1/places/A?languageCode=en');
    expect(init!.headers).toMatchObject({ 'X-Goog-Api-Key': KEY });
  });
  it('key 不对就停，不再问剩下的，已经查到的留下', async () => {
    fetcher.mockImplementation(async (url) => (String(url).includes('/P0?') ? answer(200, { displayName: { text: 'Tea' }, types: ['cafe'] }) : refused(400, 'API_KEY_INVALID')));
    const r = await askNames(Array.from({ length: 25 }, (_, i) => `P${i}`), KEY);
    expect(Object.keys(r.names)).toEqual(['P0']);
    expect(r.note).toContain('不认这个 key');
    expect(fetcher.mock.calls.length).toBeLessThan(6);
  });
  it('网站限制拦下时，告诉用户该填哪个网址', async () => {
    fetcher.mockImplementation(async () => refused(403, 'API_KEY_HTTP_REFERRER_BLOCKED'));
    expect((await askNames(['A'], KEY)).note).toContain('https://example.com/*');
  });
  it('地点已经不在了算查过；网络断了算没查到，三次就停', async () => {
    fetcher.mockImplementation(async () => refused(404, ''));
    expect((await askNames(['A'], KEY)).names.A!.food).toBeNull();
    fetcher.mockImplementation(async () => { throw new TypeError('offline'); });
    const r = await askNames(Array.from({ length: 25 }, (_, i) => `P${i}`), KEY);
    expect([r.errors >= 3, r.errors <= 6, r.note]).toEqual([true, true, undefined]);
  });
  it('中途停下就抛出', async () => {
    const stop = new AbortController();
    fetcher.mockImplementation(async () => { stop.abort(); throw new DOMException('', 'AbortError'); });
    await expect(askNames(['A'], KEY, stop.signal)).rejects.toThrow();
  });
});

it('餐饮类型和命令行工具一致', () => {
  const list = (text: string) => [...text.matchAll(/["'](\w+)["']/g)].map((m) => m[1]).sort();
  expect(list(/new Set\(\[(.*?)\]\)/s.exec(source)![1]!)).toEqual(list(/FOOD_TYPES = \{(.*?)\}/s.exec(python)![1]!));
  expect([isFood({ primaryType: 'thai_restaurant' }), isFood({ primaryType: 'shopping_mall', types: ['cafe'] }), isFood({ types: ['cafe'] }), isFood({})]).toEqual([true, false, true, false]);
});

it('粘贴的 key 去掉空白，不像 key 的不发', () => {
  expect(cleanKey(` ${KEY}\n`)).toBe(KEY);
  for (const bad of ['', 'abc', 'my key is secret 1234567890']) expect(cleanKey(bad)).toBe('');
});
