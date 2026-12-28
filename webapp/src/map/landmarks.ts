import * as region from '#region';

export type Spot = 'college' | 'elementary' | 'middle' | 'high' | 'school' | 'park' | 'sight' | 'bridge' | 'museum' | 'zoo' | 'ride' | 'stadium' | 'station' | 'mall' | 'market' | 'hospital' | 'library' | 'hall' | 'church';

/** Name on the map, first zoom step it shows at (1 = whole region, 3 = city), latitude, longitude, and
 * the OpenStreetMap names of the same place when they differ. */
export type Landmark = [name: string, level: 1 | 2 | 3, lat: number, lng: number, ...osmNames: string[]];

const entries = Object.entries(region.landmarks.known) as [Spot, Landmark[]][];

export const landmarks = {
  type: 'FeatureCollection' as const,
  features: entries.flatMap(([spot, list]) => list.map(([name, level, lat, lng]) => ({
    type: 'Feature' as const, properties: { spot, name, level }, geometry: { type: 'Point' as const, coordinates: [lng, lat] },
  }))),
};

/** Names the tiles should not draw: already drawn from the list above, or gone. MapLibre refuses the whole
 * style if one name comes twice, so remove repeats last. */
export const landmarkNames = [...new Set([...region.landmarks.gone, ...entries.flatMap(([, list]) => list.flatMap(([name, , , , ...osm]) => [name, ...osm]))]
  .flatMap((name) => [name, name.replaceAll("'", '’')]))];
