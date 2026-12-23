import { describe, expect, it } from 'vitest';
import { pack, slim } from './timeline';

const visit = (id: string, semanticType = 'Unknown', extra = {}) => ({ startTime: 'a', endTime: 'b', visit: { hierarchyLevel: '0', probability: '0.9', topCandidate: { placeID: id, semanticType, placeLocation: 'geo:37.3,-121.9', probability: '0.5' }, ...extra } });

describe('slim', () => {
  it('只留停留，去掉路线、家和外层商场', () => {
    const out = slim([visit('A'), visit('H', 'Inferred Home'), visit('M', 'Unknown', { hierarchyLevel: '1' }), visit('W', 'Work'), { timelinePath: [{ point: 'geo:1,2' }] }, { activity: {} }]) as any[];
    expect(out.map((s) => s.visit.topCandidate.placeID)).toEqual(['A', 'W']);
    expect(JSON.stringify(out)).not.toContain('probability');
  });
  it('认得 Android 和旧版 Takeout', () => {
    const android = { semanticSegments: [{ startTime: 'a', endTime: 'b', visit: { topCandidate: { placeId: 'A', placeLocation: { latLng: '37.1°, -122.1°' } } } }], rawSignals: [1] };
    expect(slim(android)).toEqual({ semanticSegments: [{ startTime: 'a', endTime: 'b', visit: { topCandidate: { placeID: 'A', semanticType: undefined, placeLocation: { latLng: '37.1°, -122.1°' } } } }] });
    const old = { timelineObjects: [{ placeVisit: { location: { placeId: 'A', name: 'X' }, duration: { startTimestamp: 'a' }, otherCandidateLocations: [1] } }, { activitySegment: {} }] };
    expect(slim(old)).toEqual({ timelineObjects: [{ placeVisit: { location: { placeId: 'A', name: 'X' }, duration: { startTimestamp: 'a' } } }] });
  });
  it('别的 JSON 报错', () => {
    for (const bad of [{ foo: 1 }, 3, null]) expect(() => slim(bad)).toThrow('看不懂');
  });
  it('压缩后能还原', async () => {
    const blob = await pack(new Blob([JSON.stringify([visit('A')])]));
    expect(blob.type).toBe('application/gzip');
    expect(await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).json()).toHaveLength(1);
  });
});
