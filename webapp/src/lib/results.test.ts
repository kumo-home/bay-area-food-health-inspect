import { describe, expect, it } from 'vitest';
import { needsSinglePanel } from '../components/Panel';
import { countyCounts, forCounty, inBounds, matchPlaces } from './results';
import type { Place } from './types';

const places = [
  { key: 'A', name: 'La Ceiba Mariscos', where: 'Oakland', county: 'alameda', lat: 37.8, lng: -122.2 },
  { key: 'B', name: 'By the Teashore', where: 'San Jose', county: 'santa_clara', lat: 37.3, lng: -121.9 },
  { key: 'C', name: '7 Leaves', where: 'Oakland', county: 'alameda', lat: null, lng: null },
] as Place[];

describe('筛选范围', () => {
  it('换店后旧详情不再匹配，切县前仍可看到其他县的命中数', () => {
    const hits = matchPlaces(places, 'By the Teashore').places;
    expect(hits.map((p) => p.key)).toEqual(['B']);
    expect(countyCounts(hits)).toEqual({ santa_clara: 1 });
    expect(forCounty(hits, 'alameda')).toEqual([]);
    expect(forCounty(hits, null)).toBe(hits);
    expect(matchPlaces(places, 'zzzzqqxx').places).toEqual([]);
  });

  it('地图边界只影响列表和计数，无坐标的店只出现在不限地图的名单中', () => {
    const hits = matchPlaces(places, 'Oakland').places;
    const listed = inBounds(hits, [-123, 37.8, -122.2, 38]);
    expect(listed.map((p) => p.key)).toEqual(['A']);
    expect(countyCounts(listed)).toEqual({ alameda: 1 });
    expect(inBounds(hits, null)).toHaveLength(2);
  });

  it('输入邮编或地址时不提前清空，数字开头的店名仍然可查', () => {
    for (const q of ['94025', '10123 N Main St']) {
      expect(matchPlaces(places, q)).toEqual({ places, filterText: '', near: false });
    }
    expect(matchPlaces(places, '7 Leaves').places).toEqual([places[2]]);
  });
});

it('列表和详情都打开时给搜索框留出空间，也考虑折叠和手动拉宽', () => {
  for (const w of [768, 931, 1024]) expect(needsSinglePanel(w, 392, 400)).toBe(true);
  expect(needsSinglePanel(1280, 392, 400)).toBe(false);
  expect(needsSinglePanel(1280, 510, 510)).toBe(true);
  expect(needsSinglePanel(1024, 116, 400)).toBe(false);
});
