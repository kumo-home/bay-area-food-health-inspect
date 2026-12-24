import { afterEach, expect, test, vi } from 'vitest';

afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

const HOUR = 3600;
const now = 1_000_000_000_000;
const saved = (hours: number, stale = false) => ({ stale, saved_at: now / 1000 - hours * HOUR });

test('线上按保存时间判断过期：近期名单 1 小时，全部历史 6 小时', async () => {
  vi.stubEnv('VITE_HOSTED', '1');
  const { isStale } = await import('./hooks');
  expect([isStale(saved(0.9), false, now), isStale(saved(1.1), false, now)]).toEqual([false, true]);
  expect([isStale(saved(5.9), true, now), isStale(saved(6.1), true, now)]).toEqual([false, true]);
  expect(isStale(saved(0, true), false, now)).toBe(true);
  expect(isStale({ stale: false, saved_at: null }, false, now)).toBe(false);
});

test('本机版只看服务器给的 stale', async () => {
  const { isStale } = await import('./hooks');
  expect([isStale(saved(30), true, now), isStale(saved(0, true), true, now)]).toEqual([false, true]);
});
