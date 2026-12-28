import { describe, expect, it } from 'vitest';
import * as bay from '../regions/bay';
import { findOffices, mealsFirst, nearOffice, shopsIn } from './offices';

const find = (text: string) => findOffices(bay.offices, text);
const titles = (text: string) => find(text).list.map((o) => `${o.company} ${o.title}`);

describe('湾区的办公楼编号', () => {
  it.each([
    ['US-MTV-43', 'Google Building 43'], ['MTV-1950', 'Google Building 1950'], ['mtv 1950', 'Google Building 1950'], ['Google 1950', 'Google Building 1950'], ['谷歌 43', 'Google Building 43'], ['US-MTV-CL3', 'Google CL3'], ['cl3', 'Google CL3'], ['US-SVL-HMBLT4', 'Google HMBLT4'], ['mp5', 'Google MP5 · Moffett Place 5'], ['Google 2061', 'Google STLN2061'],
    ['IL04', 'Apple IL04 · Infinite Loop 4'], ['il4', 'Apple IL04 · Infinite Loop 4'], ['Infinite Loop 4', 'Apple IL04 · Infinite Loop 4'], ['Tantau 9', 'Apple TA09 · Tantau 9'], ['苹果 TA09', 'Apple TA09 · Tantau 9'], ['De Anza 7', 'Apple De Anza 7'],
    ['MPK21', 'Meta MPK21'], ['mpk 21', 'Meta MPK21'], ['Building 21', 'Meta MPK21'], ['Facebook Building 21', 'Meta MPK21'], ['SUN 102', 'Meta SUN102'],
    ['SJC13', 'Amazon SJC13'], ['sfo 28', 'Amazon SFO28'], ['SFO-28', 'Amazon SFO28'], ['领英 950', 'LinkedIn Building 950'], ['LinkedIn Building 1', 'LinkedIn Building 1'], ['US-MTV-B48', 'Google Building 48'], ['Google E475', 'Google E475'],
  ])('%s → %s', (text, title) => {
    expect(titles(text)).toEqual([title]);
    expect(find(text).code).toBe(true);
  });
  it.each([['Apple Park', 'Apple Apple Park'], ['苹果 Apple Park', 'Apple Apple Park'], ['Gradient Canopy', 'Google Gradient Canopy'], ['Bay View', 'Google Bay View'], ['Voyager', 'NVIDIA Voyager'], ['Meta San Francisco', 'Meta Park Tower']])('楼名 %s → %s', (text, title) => expect(titles(text)).toEqual([title]));
  it('几家公司都有的楼号都列出来', () => {
    expect(titles('Building 40')).toEqual(['Google Building 40', 'Meta MPK40']);
    expect(titles('Google Building 40')).toEqual(['Google Building 40']);
  });
  it.each(['SFO', 'SJC', '1950', '94043', 'San Francisco', 'Mountain View', 'park', 'Building 99', 'Apple', 'google', 'us', 'mtv', 'Pho 84', '7 Leaves', 'SEA42'])('%s 不是编号', (text) => expect(find(text).list).toEqual([]));
  it('楼名打一半或打错几个字母也找得到，数字不能错', () => {
    expect(titles('gradient canpy')).toEqual(['Google Gradient Canopy']);
    expect(titles('tantua 5')).toEqual(['Apple TA05 · Tantau 5']);
    expect(titles('apple prk')).toContain('Apple Apple Park');
    expect(find('tantau').list).toHaveLength(5);
    expect(titles('Tantau 6')).toEqual([]);
  });
  it('搜索地点的名字不重复公司名', () => {
    expect(nearOffice(find('Apple Park').list[0]!, 1).label).toBe('Apple Park');
    expect(nearOffice(find('MPK21').list[0]!, 1).label).toBe('MPK21');
    expect(nearOffice(find('mp5').list[0]!, 1).label).toBe('Google MP5 Moffett Place 5');
  });
});

it('编号和楼名不重复，位置都在湾区内', () => {
  for (const [company, rows] of Object.entries(bay.offices)) {
    for (const at of [0, 1] as const) {
      const all = rows.map((r) => r[at]).filter(Boolean);
      expect(new Set(all).size, company).toBe(all.length);
    }
    for (const [code, name, , city, lat, lng] of rows) {
      expect(code || name).toBeTruthy();
      expect(city).toBeTruthy();
      expect(lat > 37.2 && lat < 37.85 && lng > -122.52 && lng < -121.85, code || name).toBe(true);
    }
  }
});

describe('登记在楼里的', () => {
  const row = (name: string, address: string, city: string, lat: number | null, lng: number | null) => ({ name, address, city, lat, lng });
  const inside = (text: string, ...rows: ReturnType<typeof row>[]) => shopsIn(find(text).list[0]!, rows).map((r) => r.name);
  it('几栋楼共用门牌时，按写明的楼号分开', () => {
    const rows = [row("Yoshka's Cafe @ Google", '1600 AMPHITHEATRE PY 43', 'MOUNTAIN VIEW', 37.42203, -122.08451), row('GOOGLE BLDG 40 CATERING PANTRY & BAKERY', '1600 AMPHITHEATRE PY BLDG 40', 'MOUNTAIN VIEW', 37.42203, -122.08451), row('GOOGLE - BLDG 40 - 2ND FL', '1600 AMPHITHEATRE PY', 'MOUNTAIN VIEW', 37.422, -122.08396), row('B41 - MK 3 @ GOOGLE', '1600 AMPHITHEATRE PY 41', 'MOUNTAIN VIEW', 37.42319, -122.08599)];
    expect(inside('Google 43', ...rows)).toEqual(["Yoshka's Cafe @ Google"]);
    expect(inside('Google 40', ...rows)).toEqual(['GOOGLE BLDG 40 CATERING PANTRY & BAKERY', 'GOOGLE - BLDG 40 - 2ND FL']);
    expect(inside('Google 41', ...rows)).toEqual(['B41 - MK 3 @ GOOGLE']);
    expect(inside('TC4', row('GOOGLE TECH CORNERS - BLDG 4 - 4TH FL', '809 11TH AV', 'SUNNYVALE', 37.40319, -122.03374), row('GOOGLE TECH CORNERS - BLDG 6 - 3RD FL', '809 11TH AV', 'SUNNYVALE', 37.40319, -122.03374))).toEqual(['GOOGLE TECH CORNERS - BLDG 4 - 4TH FL']);
  });
  it('县里坐标标错、街道后缀或方向没写，地址对得上就算', () => {
    expect(inside('Google 1220', row('GOOGLE- ROOT CAFE', '1220 CHARLESTON RD', 'MOUNTAIN VIEW', 37.42175, -122.09956), row('X', '1220 CHARLESTON RD', 'PALO ALTO', 37.5, -122.3))).toEqual(['GOOGLE- ROOT CAFE']);
    expect(inside('Google 1395', row('GOOGLE MIXIT CAFE', '1395 CHARLESTON', 'MOUNTAIN VIEW', 37.41993, -122.07703))).toHaveLength(1);
    expect(inside('TA07', row('APPLE-TA07B-ESPRESSO BAR', '10100 TANTAU AV', 'CUPERTINO', 37.32452, -122.00562))).toHaveLength(1);
  });
  it('登记名里的编号', () => {
    expect(inside('RW14', row('APPLE-RW14-ESPRESSO BAR', '1 RESULTS WY', 'CUPERTINO', 37.3166, -122.05079), row('APPLE-RW16-CAFFE MAC', '16 RESULTS WY', 'CUPERTINO', 37.3166, -122.05079))).toEqual(['APPLE-RW14-ESPRESSO BAR']);
  });
  it('吃饭的地方排在茶水间前面', () => {
    const names = ['GOOGLE - MOFFETT PLACE 1 - MK (LEVEL2)', 'INREACH - META 1180 SUN 102 - FLOOR 2', 'GOOGLE - MOFFETT PLACE 1 - STREET MARKET CAFE', 'LINKEDIN - 3RD FLOOR MICRO KITCHEN', 'LINKEDIN - 1ST FLOOR CAFE'];
    expect(mealsFirst(names.map((name) => ({ name }))).map((s) => s.name).slice(0, 2)).toEqual(['GOOGLE - MOFFETT PLACE 1 - STREET MARKET CAFE', 'LINKEDIN - 1ST FLOOR CAFE']);
  });
});
