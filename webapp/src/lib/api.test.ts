import { afterEach, expect, it, vi } from 'vitest';
import { getHealth, suggestAddress } from './api';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('悬停和打开明细共用一次请求，过期后再查一次', async () => {
  vi.useFakeTimers();
  const fetch = vi.fn(async () => Response.json({ status: 'ok' }));
  vi.stubGlobal('fetch', fetch);
  const first = getHealth('test:one');
  expect(getHealth('test:one')).toBe(first);
  await first;
  vi.advanceTimersByTime(60 * 60 * 1000);
  await getHealth('test:one');
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('不缓存失败结果，重试会发起新请求', async () => {
  const fetch = vi.fn(async () => Response.json({ status: 'source_unavailable' }));
  vi.stubGlobal('fetch', fetch);
  await getHealth('test:retry');
  await getHealth('test:retry');
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('地址建议接收取消信号，搜索词不进入网址', async () => {
  const fetch = vi.fn(async () => Response.json({ status: 'ok', items: [] }));
  vi.stubGlobal('fetch', fetch);
  const { signal } = new AbortController();
  await suggestAddress('123 Example', signal);
  expect(fetch).toHaveBeenCalledWith('/api/suggest', expect.objectContaining({ method: 'POST', signal }));
});
