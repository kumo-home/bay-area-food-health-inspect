import { describe, expect, it, vi } from 'vitest';
import * as seattle from '../regions/seattle';
import { findOffices, nearOffice, officeLeads, shopsIn } from './offices';
import { matchPlaces } from './results';
import type { Place } from './types';

vi.mock('#region', () => import('../regions/seattle'));

const find = (text: string) => findOffices(seattle.offices, text);
const titles = (text: string) => find(text).list.map((o) => `${o.company} ${o.title}`);

describe('办公楼编号', () => {
  it.each(['SEA42', 'sea42', 'SEA 42', 'sea-42', ' Amazon SEA42 ', '亚马逊 SEA42', '亚马逊sea42'])('%s', (text) => {
    expect(find(text).code).toBe(true);
    expect(find(text).list).toMatchObject([{ company: 'Amazon', title: 'SEA42 · re:Invent', address: '2121 8th Ave', city: 'Seattle' }]);
  });
  it.each(['Building 16', 'building16', 'Bldg 16', 'B16', 'b 16', 'MS Building 16', 'Microsoft Building 16', 'microsoft 16', 'MSFT B16', '微软16号楼', '微软 16', '16号楼'])('%s', (text) => {
    expect(find(text)).toMatchObject({ code: true, list: [{ company: 'Microsoft', title: 'Building 16', address: '3600 157th Ave NE' }] });
  });
  it('没打完的编号列出几个，但不算认准', () => {
    expect(find('SEA4').code).toBe(false);
    expect(titles('SEA4')).toHaveLength(5);
    expect(titles('SEA10')).toEqual(['Amazon SEA102 · Cloud9', 'Amazon SEA104 · Grace', 'Amazon SEA106', 'Amazon SEA107 · Blueshift']);
  });
  it.each(['SEA', 'SEA999', '16', '42', '98052', 'Building 999', 'amazon', 'Microsoft', 'google', 'b', '', 'building', '海底捞', 'Google Building 16', 'Amazon Building 16'])('%s 不是编号', (text) => expect(find(text).list).toEqual([]));
});

describe('楼名', () => {
  it.each([['re:Invent', 'SEA42 · re:Invent'], ['reinvent', 'SEA42 · re:Invent'], ['Doppler', 'SEA40 · Doppler'], ['day one', 'SEA41 · Day 1'], ['Amazon Dopp', 'SEA40 · Doppler'], ['the spheres', 'SEA46 · The Spheres'], ['Spheres', 'SEA46 · The Spheres']])('%s → %s', (text, title) => {
    expect(find(text)).toMatchObject({ code: false, list: [{ company: 'Amazon', title }] });
  });
  it.each([['lowflying', 'part', 'SEA84 · Lowflyinghawk'], ['low flying', 'part', 'SEA84 · Lowflyinghawk'], ['LowFlying  HAW', 'part', 'SEA84 · Lowflyinghawk'], ['flying hawk', 'part', 'SEA84 · Lowflyinghawk'], ['lowflyng', 'typo', 'SEA84 · Lowflyinghawk'], ['lowflyinghwak', 'typo', 'SEA84 · Lowflyinghawk'], ['Dopp', 'part', 'SEA40 · Doppler'], ['low', 'part', 'SEA84 · Lowflyinghawk'], ['dopler', 'typo', 'SEA40 · Doppler'], ['reinvnt', 'typo', 'SEA42 · re:Invent'], ['sphere', 'part', 'SEA46 · The Spheres']])('%s 大致是 %s：%s', (text, loose, title) => {
    expect(find(text)).toMatchObject({ code: false, loose, list: [{ title }] });
    expect(find(text).list).toHaveLength(1);
  });
  it('楼名像店名时，店在前面', () => {
    expect(officeLeads(find('lowflying'), 'lowflying', ['Flying Fish'])).toBe('first');
    expect(officeLeads(find('hawk'), 'hawk', ["Hawk's Grill"])).toBe('after');
    expect(officeLeads(find('otter'), 'otter', ['Otter Bar'])).toBe('after');
    expect(officeLeads(find('dopler'), 'dopler', ['Kepler'])).toBe('after');
    expect(officeLeads(find('capital'), 'capital', ['Capital Grille'])).toBe('hidden');
    expect(officeLeads(find('SEA42'), 'SEA42', ['Sea 42 Grill'])).toBe('first');
  });
  it('太短、太泛的词，或者写到后面成了别的词，都不算', () => {
    for (const text of ['do', 'the', 'studio', 'building', 'SEA999', 'oter']) expect(titles(text), text).toEqual([]);
    expect(titles('Primer')).toEqual([]);
    expect(titles('Metal')).toEqual([]);
    expect(titles('Meta Building X')).toEqual(['Meta Building X']);
    expect(titles('Microsoft Studio H')).toEqual(['Microsoft Studio H']);
  });
});

it('编号和楼名不重复，位置都在本地区内', () => {
  for (const [company, rows] of Object.entries(seattle.offices)) {
    const codes = rows.map((r) => r[0]).filter(Boolean);
    const names = rows.map((r) => r[1]).filter(Boolean);
    expect(new Set(codes).size, company).toBe(codes.length);
    expect(new Set(names).size, company).toBe(names.length);
    for (const [code, name, , city, lat, lng] of rows) {
      expect(code || name).toBeTruthy();
      expect(city).toBeTruthy();
      expect(lat > seattle.area.south && lat < seattle.area.north && lng > seattle.area.west && lng < seattle.area.east, code || name).toBe(true);
    }
  }
});

it('选中后成为搜索地点，名字里没有逗号', () => {
  expect(nearOffice(find('SEA42').list[0]!, 1)).toMatchObject({ label: 'SEA42 re:Invent', miles: 1, me: false });
  expect(nearOffice(find('B16').list[0]!, 1).label).toBe('Microsoft Building 16');
  for (const o of ['google south lake union'].flatMap((x) => find(x).list)) expect(nearOffice(o, 1).label).not.toContain(',');
});

it('没有编号表的地区什么都不提示', () => expect(findOffices({}, 'SEA42').list).toEqual([]));

describe('登记在楼里的', () => {
  const row = (name: string, address: string, city: string, lat: number | null, lng: number | null) => ({ name, address, city, lat, lng });
  const inside = (text: string, ...rows: ReturnType<typeof row>[]) => shopsIn(find(text).list[0]!, rows).map((r) => r.name);
  it('同一地址的都算，不只公司食堂', () => {
    expect(inside('SEA40', row('AMAZON DOPPLER CAFE', '2021 7TH AVE', 'SEATTLE', 47.6151, -122.3384), row('STARBUCKS COFFEE #25577', '2021 7TH AVENUE, 100', 'SEATTLE', 47.6151, -122.3384), row('NEXT DOOR', '2031 7TH AVE', 'SEATTLE', 47.6153, -122.3389)))
      .toEqual(['AMAZON DOPPLER CAFE', 'STARBUCKS COFFEE #25577']);
  });
  it('登记在隔壁，但名字写着这栋楼', () => {
    expect(inside('SEA39', row('AMAZON NESSIE CAFE', '515 WESTLAKE AVE N', 'SEATTLE', 47.6241, -122.3388), row('NESSIE TOYS', '515 WESTLAKE AVE N', 'SEATTLE', 47.6241, -122.3388))).toEqual(['AMAZON NESSIE CAFE']);
    expect(inside('SEA112', row('AMAZON SEA 112 KIOSK', '1 OTHER ST', 'BELLEVUE', 47.6148, -122.1968), row('AMAZON SEA1121', '1 OTHER ST', 'BELLEVUE', 47.6148, -122.1968))).toEqual(['AMAZON SEA 112 KIOSK']);
  });
  it('微软的楼号要整个对上，两栋合用的都算', () => {
    const cafe = row('BUILDING 40/41 - CAFÉ 40/41', '15567 NE 31ST ST', 'REDMOND', 47.637, -122.1332);
    expect(inside('B40', cafe)).toHaveLength(1);
    expect(inside('B41', cafe)).toHaveLength(1);
    expect(inside('B4', cafe)).toHaveLength(0);
  });
  it('没有坐标的按城市和地址；别处的同名地址不算', () => {
    expect(inside('B33', row('BUILDING 33 - MICROSOFT B33', '16070 NE 36TH ST', 'REDMOND', null, null))).toHaveLength(1);
    expect(inside('B33', row('BUILDING 33', '16070 NE 36TH ST', 'BOTHELL', null, null), row('X', '16070 NE 36TH ST', 'KIRKLAND', 47.7, -122.2))).toHaveLength(0);
  });
  it('名单也换成楼里的，不列拼写相近的', () => {
    const place = (key: string, name: string) => ({ key, name, where: '' }) as Place;
    const all = [place('king:1', 'Amazon S'), place('king:2', 'Sea 421'), place('king:3', 'Other')];
    expect(matchPlaces(all, 'SEA42', new Set(['king:1']))).toMatchObject({ near: false, filterText: 'SEA42' });
    expect(matchPlaces(all, 'SEA42', new Set(['king:1'])).places.map((p) => p.key)).toContain('king:1');
    expect(matchPlaces(all, 'SEA42', new Set(['king:1'])).places.map((p) => p.key)).not.toContain('king:3');
  });
});
