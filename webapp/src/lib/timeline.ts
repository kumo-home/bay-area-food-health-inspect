/** 部署在网上时用：时间线先在浏览器里精简再上传。只留停留过的地点和起止时间，
 *  去掉路线、活动和家的位置（服务器本来就会跳过它们），9 MB 的文件通常只剩几百 KB。 */

type Row = Record<string, any>;

const MAX_FILE = 200 * 1024 * 1024;
const MAX_UPLOAD = 4_200_000;

const isHome = (kind: unknown) => String(kind ?? '').toLowerCase().includes('home');

function segments(rows: Row[]): Row[] {
  return rows.flatMap((s) => {
    const v = s?.visit;
    const c = v?.topCandidate;
    const id = c?.placeID ?? c?.placeId;
    if (!id || String(v.hierarchyLevel ?? 0) !== '0' || isHome(c.semanticType)) return [];
    return [{ startTime: s.startTime, endTime: s.endTime, visit: { topCandidate: { placeID: id, semanticType: c.semanticType, placeLocation: c.placeLocation } } }];
  });
}

function takeout(rows: Row[]): Row[] {
  return rows.flatMap((o) => {
    const l = o?.placeVisit?.location;
    if (!l?.placeId || isHome(l.semanticType)) return [];
    const { placeId, latitudeE7, longitudeE7, semanticType, name, address } = l;
    return [{ placeVisit: { location: { placeId, latitudeE7, longitudeE7, semanticType, name, address }, duration: o.placeVisit.duration } }];
  });
}

export function slim(data: any): unknown {
  if (Array.isArray(data)) return segments(data);
  if (Array.isArray(data?.semanticSegments)) return { semanticSegments: segments(data.semanticSegments) };
  if (Array.isArray(data?.timelineObjects)) return { timelineObjects: takeout(data.timelineObjects) };
  throw new Error('看不懂这个文件：需要 Google Maps 时间线导出的 JSON。');
}

export async function pack(file: Blob): Promise<Blob> {
  if (file.size > MAX_FILE) throw new Error('文件超过 200 MB，太大了。');
  const small = new Blob([JSON.stringify(slim(JSON.parse(await file.text())))]);
  const zipped = await new Response(small.stream().pipeThrough(new CompressionStream('gzip'))).blob();
  if (zipped.size > MAX_UPLOAD) throw new Error('停留记录太多，超过了上传上限（4 MB）。');
  return new Blob([zipped], { type: 'application/gzip' });
}
