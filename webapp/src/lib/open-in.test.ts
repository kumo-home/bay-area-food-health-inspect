import { describe, expect, it } from 'vitest';
import { mapLink, yelp } from './open-in';

const shop = { name: 'Tom & Jerry’s', lat: 37.3, lng: -121.9, approx: false };
const address = '1 Example St, San Jose, CA 95112';
const read = (link: string) => Object.fromEntries(new URL(link).searchParams);

describe('links for other apps', () => {
  it('gives iPhones an Apple Maps place with the address', () => {
    const link = mapLink(shop, address, true);
    expect(link).toMatch(/^https:\/\/maps\.apple\.com\/place\?/);
    expect(read(link)).toEqual({ address, coordinate: '37.3,-121.9', name: shop.name });
  });
  it('leaves out estimated or missing coordinates', () => {
    expect(read(mapLink({ ...shop, approx: true }, address, true))).not.toHaveProperty('coordinate');
    expect(read(mapLink({ ...shop, lat: null }, address, true))).not.toHaveProperty('coordinate');
  });
  it('gives other phones a Google Maps link', () => {
    expect(read(mapLink(shop, address, false))).toEqual({ api: '1', query: `${shop.name} ${address}` });
  });
  it('searches Yelp by name near the address', () => {
    expect(read(yelp(shop.name, address))).toEqual({ find_desc: shop.name, find_loc: address });
  });
});
