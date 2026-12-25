import { describe, expect, it } from 'vitest';
import cases from '../../tests/visit_cases.json';
import { parseExport, readTimeline, selectStays, splitAddress, toResult, unnamed } from './timeline';
import type { PlaceName } from './types';

const day = (ms: number) => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
const file = (data: unknown) => new File([JSON.stringify(data)], 'Timeline.json');
const stay = (id: string, visits = 1, name = '', address = '') => ({ id, lat: 37.3, lng: -121.9, name, address, visits, last: Date.parse('2026-11-06T07:30:00Z'), times: [] });
const named = (name: string, food: boolean | null): PlaceName => ({ name, address: name && '1 Example St, San Jose, CA 95129, USA', food });

describe('和命令行工具的结果一致（tests/visit_cases.json，Python 那边也跑）', () => {
  it.each(cases)('$name', (c) => {
    const stays = selectStays(parseExport(c.data), { minMinutes: c.min_minutes, nearWork: c.near_work });
    expect(stays.map(({ last, times, ...s }) => ({ ...s, last_visit: day(last) }))).toEqual(c.expected);
  });
});

describe('读文件', () => {
  it('别的 JSON 报错', () => {
    for (const bad of [{ foo: 1 }, 3, null]) expect(() => parseExport(bad)).toThrow('看不懂');
  });
  it('可以一次选多个 Takeout 月份，别的格式不行', async () => {
    const takeout = cases.find((c) => c.name === 'Takeout')!.data;
    expect(await readTimeline([file(takeout), file(takeout)])).toHaveLength(6);
    await expect(readTimeline([file([]), file([])])).rejects.toThrow('Takeout');
  });
});

describe('店名', () => {
  it('只列出还不知道的，而且不按到访先后', () => {
    expect(unnamed([stay('C'), stay('A'), stay('B'), stay('T', 1, 'Old Cafe')], new Map([['B', named('B', true)]]))).toEqual(['A', 'C']);
  });
  it('只留餐饮，按次数排', () => {
    const names = new Map([['A', named('Noodle', true)], ['B', named('Shoes', false)], ['C', named('Tea', true)], ['GONE', named('', null)]]);
    const out = toResult([stay('A'), stay('B', 9), stay('C', 3), stay('GONE'), stay('NEW')], names);
    expect(out.places.map((p) => p.name)).toEqual(['Tea', 'Noodle']);
    expect(out.unresolved).toBe(1);
    expect(out.places[0]).toMatchObject({ key: 'C', street: '1 Example St', city: 'San Jose', last_visit: '2026-11-05' });
  });
  it('旧版 Takeout 没有类型时，有店名的都留下', () => {
    expect(toResult([stay('A', 1, 'Old Cafe'), stay('B')], new Map()).places.map((p) => p.name)).toEqual(['Old Cafe']);
  });
  it('拆地址', () => {
    expect(splitAddress('1 Mall Rd, Suite 5, San Jose, CA 95128, USA')).toEqual(['1 Mall Rd, Suite 5', 'San Jose']);
    expect(splitAddress('')).toEqual(['', '']);
  });
});
