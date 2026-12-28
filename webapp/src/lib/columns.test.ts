import { afterEach, expect, it, vi } from 'vitest';
import sample from '../../tests/columns_case.json';
import { getRecent } from './api';
import { unpack } from './columns';
import type { Columns } from './types';

vi.mock('#region', async () => await import('../regions/seattle'));
afterEach(() => vi.unstubAllGlobals());

const columns = sample.columns as unknown as Columns;

it('按列打包的名单还原后和原来一样（服务器用同一份样例测打包）', () => {
  expect(unpack({ status: 'ok', columns })).toEqual({ status: 'ok', shops: sample.rows });
  expect(unpack({ columns: { count: 0 } as Columns }).shops).toEqual([]);
});

/** Answer /api/recent: the list has listTag, the time part has timeTag. */
function serve(listTag: string, timeTag: string | null) {
  const asked: string[] = [];
  vi.stubGlobal('fetch', async (url: string) => {
    const part = new URL(url, 'http://x').searchParams.get('part')!;
    asked.push(part);
    if (part === 'time' && timeTag === null) return new Response('{}', { status: 503 });
    return Response.json(part === 'list' ? { county: 'king', status: 'ok', items: [], tag: listTag, columns } : { tag: timeTag, since: '2025-12-26', saved_at: 5, stale: false, refresh_failed: false });
  });
  return asked;
}

it('名单和取回时间对得上才算新；对不上或没取到时间就标成过期', async () => {
  serve('a', 'a');
  expect(await getRecent('king', false, false)).toMatchObject({ stale: false, saved_at: 5, tag: 'a' });
  serve('a', 'b');
  expect(await getRecent('king', false, false)).toMatchObject({ stale: true, saved_at: null, tag: 'a' });
  serve('a', null);
  expect(await getRecent('king', false, false)).toMatchObject({ stale: true, saved_at: null });
});

it('更新时先问名单变了没有，没变就不再下载', async () => {
  serve('a', 'a');
  const have = await getRecent('king', false, false);
  const same = serve('a', 'a');
  const now = await getRecent('king', true, false, have);
  expect(same).toEqual(['time']);
  expect(now.shops).toBe(have.shops);
  const changed = serve('b', 'b');
  expect(await getRecent('king', true, false, have)).toMatchObject({ stale: false, tag: 'b' });
  expect(changed).toEqual(['time', 'list']);
});
