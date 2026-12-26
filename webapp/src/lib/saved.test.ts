import { describe, expect, it } from 'vitest';
import { cellPoint, parseCsv, placeId, readSaved, savedStays } from './saved';

const link = (name: string, a = '0x808fbb37673c2507', b = '0x4b12cc71ee9fa7b4') => `https://www.google.com/maps/place/${name}/data=!4m2!3m1!1s${a}:${b}`;
/** Same as the real export from 2026-12-25: a blank line after the header, quotes written twice */
const CSV = `Title,Note,URL,Tags,Comment
,,,,
Evvia Estiatorio,"备注, ""quoted"" note",${link('Evvia+Estiatorio')},,
Pike Place Chowder,,${link('Pike+Place+Chowder', '0x54906ab2f1d2d195', '0xda5f576ec967927')},,
Dropped pin,,"https://www.google.com/maps/search/37.77,-122.41",,
A web page,,https://example.com/place/x,,
`;
const csv = (text = CSV, name = 'Eat.csv') => new File([text], name);

/** Google writes ZIP entry sizes after the data, leaving zeros in the local header. */
async function zip(files: Record<string, string>, method = 8): Promise<File> {
  const parts: Uint8Array<ArrayBuffer>[] = [];
  const directory: Uint8Array<ArrayBuffer>[] = [];
  let at = 0;
  const bytes = (size: number, put: (v: DataView) => void) => { const b = new DataView(new ArrayBuffer(size)); put(b); return new Uint8Array(b.buffer); };
  for (const [path, text] of Object.entries(files)) {
    const name = new TextEncoder().encode(path);
    const raw = new TextEncoder().encode(text);
    const data = method ? new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()) : raw;
    const local = bytes(30, (v) => { v.setUint32(0, 0x04034b50, true); v.setUint16(6, 0x808, true); v.setUint16(8, method, true); v.setUint16(26, name.length, true); });
    directory.push(bytes(46, (v) => { v.setUint32(0, 0x02014b50, true); v.setUint16(10, method, true); v.setUint32(20, data.length, true); v.setUint32(24, raw.length, true); v.setUint16(28, name.length, true); v.setUint32(42, at, true); }), name);
    parts.push(local, name, data);
    at += 30 + name.length + data.length;
  }
  const size = directory.reduce((n, b) => n + b.length, 0);
  const end = bytes(22, (v) => { v.setUint32(0, 0x06054b50, true); v.setUint16(10, Object.keys(files).length, true); v.setUint32(12, size, true); v.setUint32(16, at, true); });
  return new File([...parts, ...directory, end], 'takeout.zip');
}

describe('链接里的编号', () => {
  it('换算成 place ID，和时间线里的写法一样', () => {
    expect(placeId(0x808fbb37673c2507n, 0x4b12cc71ee9fa7b4n)).toBe('ChIJByU8Zze7j4ARtKef7nHMEks');
  });
  it('换算成大概的位置', () => {
    const [lat, lng] = cellPoint(0x808fbb37673c2507n); // Palo Alto
    expect(lat).toBeCloseTo(37.445, 2);
    expect(lng).toBeCloseTo(-122.164, 2);
    expect(cellPoint(0x54906ab2f1d2d195n)[0]).toBeCloseTo(47.61, 1); // Seattle
  });
});

describe('读收藏列表', () => {
  it('CSV 的引号、换行和 BOM', () => {
    expect(parseCsv('\ufeffa,"b, ""c""\nd"\r\n,\r\ne')).toEqual([['a', 'b, "c"\nd'], ['', ''], ['e']]);
  });
  it('只要 Google 地图上的店，湾区以外的只记个数', async () => {
    const [list, ...rest] = (await readSaved([csv()]))!;
    expect(rest).toEqual([]);
    expect(list).toMatchObject({ name: 'Eat', away: 1, places: [{ id: 'ChIJByU8Zze7j4ARtKef7nHMEks', name: 'Evvia Estiatorio' }] });
    expect(JSON.stringify(list)).not.toContain('备注');
  });
  it('表头是别的语言、店名是空的也能读', async () => {
    const [list] = (await readSaved([csv(CSV.replace('Title,Note,URL,Tags,Comment', '标题,备注,网址,标记,评论').replace('Evvia Estiatorio,"', ',"'))]))!;
    expect(list!.places[0]!.name).toBe('Evvia Estiatorio');
  });
  it.each([8, 0])('zip 里有几个列表就给几个，没有店的不算（压缩方式 %i）', async (method) => {
    const lists = await readSaved([await zip({ 'Takeout/Saved/测试 food map.csv': CSV, 'Takeout/Saved/Want to go.csv': CSV, 'Takeout/Saved/Images.csv': 'Title,Note,URL,Tags,Comment\nx,,https://example.com/a.png,,\n', 'Takeout/archive_browser.html': '<html>' }, method)]);
    expect(lists!.map((l) => l.name)).toEqual(['测试 food map', expect.stringContaining('Want to go')]);
  });
  it('星标地点的 GeoJSON，用它自己的地址和坐标', async () => {
    const data = { type: 'FeatureCollection', features: [
      { type: 'Feature', geometry: { type: 'Point', coordinates: [-122.16, 37.44] }, properties: { google_maps_url: 'http://maps.google.com/?cid=5409', location: { name: 'Noodle', address: '1 Main St, Palo Alto, CA 94301' } } },
      { type: 'Feature', geometry: { type: 'Point', coordinates: [0, 0] }, properties: { google_maps_url: 'http://maps.google.com/?cid=1', location: { name: 'Nowhere' } } },
    ] };
    const [list] = (await readSaved([new File([JSON.stringify(data)], 'Saved Places.json')]))!;
    expect(list!.name).toContain('Starred');
    expect(list!.places).toEqual([
      { id: 'saved:Noodle', name: 'Noodle', address: '1 Main St, Palo Alto, CA 94301', lat: 37.44, lng: -122.16 },
      { id: 'saved:Nowhere', name: 'Nowhere', address: '', lat: null, lng: null },
    ]);
  });
  it('时间线不归这里读；坏文件和空列表说清楚', async () => {
    expect(await readSaved([new File(['[{"startTime":"x"}]'], 'Timeline.json')])).toBeNull();
    expect(await readSaved([new File(['oops'], 'x.json')])).toBeNull();
    await expect(readSaved([csv(), new File(['[]'], 'Timeline.json')])).rejects.toThrow('分开');
    await expect(readSaved([csv('Title,URL\n')])).rejects.toThrow('没有找到');
    await expect(readSaved([await zip({ 'a.html': 'x' })])).rejects.toThrow('没有找到');
    await expect(readSaved([new File(['PK\x03\x04 broken'], 'x.zip')])).rejects.toThrow('打不开');
    await expect(readSaved([new File([new Uint8Array([0x1f, 0x8b, 8])], 'x.tgz')])).rejects.toThrow('tgz');
  });
  it('几个列表里的同一家只算一次', async () => {
    const [list] = (await readSaved([csv()]))!;
    expect(savedStays([list!, list!])).toMatchObject([{ saved: 'Evvia Estiatorio', name: '', visits: 0, last: 0, times: [] }]);
  });
});
