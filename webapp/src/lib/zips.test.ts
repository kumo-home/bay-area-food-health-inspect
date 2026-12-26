import { describe, expect, it } from 'vitest';
import data from '../data/zips.json';
import { filterByZip, indexZips, inZip, takeZips, type ZipData } from './zips';

const square = (zip: string, x: number): ZipData['features'][number] => ({
  type: 'Feature', properties: { zip, x: x + 0.05, y: 37.05 },
  geometry: { type: 'Polygon', coordinates: [
    [[x, 37], [x + 0.1, 37], [x + 0.1, 37.1], [x, 37.1], [x, 37]],
    [[x + 0.04, 37.04], [x + 0.06, 37.04], [x + 0.06, 37.06], [x + 0.04, 37.06], [x + 0.04, 37.04]],
  ] },
});
const zips = indexZips({ type: 'FeatureCollection', features: [square('90001', -122), square('90002', -121.9)] });
const a = zips.get('90001')!;

describe('邮编边界', () => {
  it('里面算，洞里和外面不算', () => {
    expect(inZip(a, -121.98, 37.02)).toBe(true);
    expect(inZip(a, -121.95, 37.05)).toBe(false);
    expect(inZip(a, -121.85, 37.02)).toBe(false);
  });
  it('线外 50 米以内也算，再远不算', () => {
    expect(inZip(a, -122.0004, 37.02)).toBe(true); // About 36 meters
    expect(inZip(a, -122.001, 37.02)).toBe(false); // About 89 meters
  });
  it('选几个就留几个里的店；没有坐标的看地址', () => {
    const p = (lng: number | null, where = '') => ({ lng, lat: lng === null ? null : 37.02, where });
    const list = [p(-121.98), p(-121.85), p(-121.7), p(null, '90002 Main St, San Jose, CA 90001, USA'), p(null, '1 Main St')];
    expect(filterByZip(list, ['90001'], zips)).toEqual([list[0], list[3]]);
    expect(filterByZip(list, ['90001', '90002'], zips)).toEqual([list[0], list[1], list[3]]);
  });
  it('输入满五位就取走，可以一次粘贴几个', () => {
    expect(takeZips('9501')).toEqual({ found: [], rest: '9501' });
    expect(takeZips('95014、95129, 95014')).toEqual({ found: ['95014', '95129'], rest: '' });
    expect(takeZips('950141')).toEqual({ found: [], rest: '95014' });
  });
  it('真实边界：Cupertino 市政厅在 95014，旧金山渡轮大厦在 94111', () => {
    const real = indexZips(data as unknown as ZipData);
    expect(real.size).toBeGreaterThan(300);
    const at = (x: number, y: number) => [...real].filter(([, z]) => inZip(z, x, y)).map(([k]) => k);
    expect(at(-122.0288, 37.3183)).toContain('95014');
    expect(at(-122.3937, 37.7955)).toContain('94111');
  });
});
