import { describe, expect, it } from 'vitest';
import { byDistance, filterNear, guess, halfTyped, milesTo, type Near, nearName, ring, wantsSuggest } from './near';
import type { Place } from './types';

const near: Near = { lat: 37.32, lng: -122.03, label: '', miles: 1, me: false };
const place = (key: string, lat: number | null, lng: number | null) => ({ key, lat, lng, where: 'x' }) as Place;

describe('分辨输入', () => {
  it.each([
    ['', 'empty'], ['  ', 'empty'],
    ['95014', 'zip'], ['95014、94085', 'zip'], ['95014 94085', 'zip'], ['95014 940', 'zip'],
    ['9501', 'name'], ['950141', 'name'],
    ['10300 Torre Ave, Cupertino', 'address'], ['3288 21st St, SF', 'address'], ['95014 Main St', 'address'],
    ['10123 N Wolfe Rd, Cupertino', 'address'], ['10123 N', 'address'],
    ['火锅', 'name'], ['Pho 24', 'name'], ['7 Leaves', 'address'], ['Castro St', 'name'],
  ])('%s → %s', (text, kind) => expect(guess(text)).toBe(kind));
});

describe('地址提示', () => {
  const shop = { name: '7 Leaves Cafe' } as Place;
  it.each([
    ['10300 To', true], ['10123 N Wo', true], ['3288 21s', true], ['3288 21', false],
    ['10300 T', true], ['10123 N', true], ['10300', false], ['Castro St', false], ['95014', false], ['7 Leaves', false],
  ])('%s → %s', (text, want) => expect(wantsSuggest(text, [shop])).toBe(want));
  it.each([
    ['10123 N', true], ['10123 N ', true], ['10123 N W', true], ['10300 T', true],
    ['10123 N Wo', false], ['10300 To', false], ['3288 21st', false],
  ])('%s 没写完 → %s', (text, half) => expect(halfTyped(text)).toBe(half));
});

describe('附近的店', () => {
  it('只留半径内的，没有坐标的不算；排序时近的在前', () => {
    const list = [place('远', 37.32, -122.0), place('近二', 37.33, -122.03), place('近一', 37.321, -122.03), place('无', null, null)];
    const out = filterNear(list, near);
    expect(out.map((p) => p.key)).toEqual(['近二', '近一']);
    expect(out[0]!.away).toBe('0.7 英里');
    expect(byDistance(out, { ...near, id: 'around' }).map((p) => p.key)).toEqual(['近一', '近二']);
  });
  it('图钉没有地址，写成地图上选的位置', () => expect(nearName({ ...near, pin: true })).toBe('地图上选的位置'));
  it('从一家店算起：它自己排第一、不写距离，同一处的保持原顺序，没有坐标的在最后', () => {
    const list = [place('无一', null, null), place('远', 37.32, -122.0), place('无二', null, null), place('邻居', 37.32, -122.03), place('店', 37.32, -122.03)];
    const out = byDistance([list[4]!, ...list.slice(0, 4)], { ...near, id: 'shop:店' });
    expect(out.map((p) => p.key)).toEqual(['店', '邻居', '远', '无一', '无二']);
    expect(out.map((p) => p.away)).toEqual([undefined, '不到 0.1 英里', '1.7 英里', undefined, undefined]);
  });
  it('圆上的点离中心正好是半径', () => {
    for (const [lng, lat] of ring({ ...near, miles: 3 })) expect(milesTo(near, { lng, lat })).toBeCloseTo(3, 5);
  });
});
