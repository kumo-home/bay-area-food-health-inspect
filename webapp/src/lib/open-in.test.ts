import { describe, expect, it } from 'vitest';
import { appleMaps, destinationLink, yelp } from './open-in';

const shop = { name: 'Tom & Jerry’s', lat: 37.3, lng: -121.9, approx: false };
const address = '1 Example St, San Jose, CA 95112';
const read = (link: string) => Object.fromEntries(new URL(link).searchParams);

describe('links for other apps', () => {
  it('opens the place in Apple Maps with the address', () => {
    const link = appleMaps(shop, address);
    expect(link).toMatch(/^https:\/\/maps\.apple\.com\/place\?/);
    expect(read(link)).toEqual({ address, coordinate: '37.3,-121.9', name: shop.name });
  });
  it('leaves out estimated or missing coordinates', () => {
    expect(read(appleMaps({ ...shop, approx: true }, address))).not.toHaveProperty('coordinate');
    expect(read(appleMaps({ ...shop, lat: null }, address))).not.toHaveProperty('coordinate');
  });
  it('shares only the address as a destination', () => {
    const link = destinationLink(address, true);
    expect(link).toMatch(/^https:\/\/maps\.apple\.com\/\?/);
    expect(read(link)).toEqual({ daddr: address, dirflg: 'd' });
    expect(read(destinationLink(address, false))).toEqual({ api: '1', query: address });
  });
  it('searches Yelp by name near the address', () => {
    expect(read(yelp(shop.name, address))).toEqual({ find_desc: shop.name, find_loc: address });
  });
});
