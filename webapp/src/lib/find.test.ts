import { expect, it } from 'vitest';
import { byMonth, foundShops, remember } from './find';
import { linkedPlace, openingHealth, withPoint } from './places';
import type { FindItem, FindResult, Shop } from './types';

const shop = (id: string): Shop => ({ id, county: 'san_mateo', name: 'KAJIKEN USA', address: '112 S B ST', city: 'SAN MATEO', zip: '94401', lat: 37.5, lng: -122.3, last: '' });

it('历史只留最近五家，重复打开的移到最前', () => {
  const five = ['a', 'b', 'c', 'd', 'e', 'f'].map(shop).reduce(remember, []);
  expect(five.map((s) => s.id)).toEqual(['f', 'e', 'd', 'c', 'b']);
  expect(remember(five, shop('d')).map((s) => s.id)).toEqual(['d', 'f', 'e', 'c', 'b']);
});

it('同名的和名字相近的分开，后回来的县接在后面', () => {
  const item = (id: string, closed = false): FindItem => ({ id, county: 'san_mateo', name: id, address: '', city: '', postal_code: '', lat: null, lng: null, last: null, closed });
  const r = (items: FindItem[], near: boolean): FindResult => ({ county: 'san_mateo', status: 'ok', items, more: false, near });
  const out = foundShops([r([item('x')], true), r([item('a'), item('old', true)], false), r([item('b')], false)]);
  expect(out.same.map((s) => s.id)).toEqual(['a', 'old', 'b']);
  expect(out.near.map((s) => s.id)).toEqual(['x']);
});

it('记录回来之前先用登记的店名地址显示，坐标缺了用提示里的', () => {
  const s = shop('smc:1');
  const first = linkedPlace(s.id, openingHealth(s))!;
  expect([first.name, first.where, first.summary, first.warning]).toEqual(['Kajiken USA', '112 S B St, San Mateo', '', '']);
  const h = { ...openingHealth(s), status: 'ok', restaurant: { ...openingHealth(s).restaurant!, latitude: null, longitude: null } };
  expect(withPoint(h, s)).toMatchObject({ approx: true, restaurant: { latitude: 37.5 } });
});

it('月份不写成原始日期', () => expect(byMonth('2026-12-02')).toBe('2026年12月'));
