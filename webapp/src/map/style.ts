import type { ExpressionSpecification, LayerSpecification, StyleSpecification, SymbolLayerSpecification } from 'maplibre-gl';
import * as region from '#region';
import { landmarkNames, landmarks, type Spot } from './landmarks';

export type Theme = 'light' | 'dark';
/** "rich" is a custom style; "plain" is the original gray style from OpenFreeMap. Select in settings. */
export type Look = 'rich' | 'plain';
type Expr = ExpressionSpecification;

const TILES = 'https://tiles.openfreemap.org/planet';
const GLYPHS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';

/** Keep the basemap muted to reserve red, yellow and green for inspection results. Increase contrast on
 * major roads. */
const PALETTE = {
  light: {
    land: '#f5f6f4', homes: '#f0f1ef', shops: '#f2eee7', works: '#ebebec', campus: '#eceef3', park: '#dde8dc', wood: '#d6e2d6', sand: '#f1ecdf',
    water: '#c2d5e1', airfield: '#e4e8ef', runway: '#d3d9e3', building: '#e6e7e6', buildingLine: '#dadcdb',
    path: '#e3e5e4', minor: '#ffffff', minorFar: '#e3e6e8', mid: '#ffffff', midEdge: '#d9dde0', main: '#ffffff', mainEdge: '#c3c9ce', fast: '#ccd4dc', fastEdge: '#98a4b0', rail: '#cfd3d6',
    city: '#29323a', town: '#46515b', area: '#75808a', road: '#69747e', waterText: '#5f7f94', spot: '#5f7488', halo: '#f7f8f7',
  },
  dark: {
    land: '#1b2127', homes: '#1f262c', shops: '#262625', works: '#22272d', campus: '#212833', park: '#1f302b', wood: '#1c2c28', sand: '#292926',
    water: '#0e1a26', airfield: '#222d3a', runway: '#32404f', building: '#262e35', buildingLine: '#2f3840',
    path: '#2a333a', minor: '#36414a', minorFar: '#2e3840', mid: '#434e58', midEdge: '#1b2127', main: '#5a6671', mainEdge: '#1b2127', fast: '#87939e', fastEdge: '#14191e', rail: '#363f47',
    city: '#e3e8ec', town: '#bcc6cf', area: '#8b97a2', road: '#98a3ad', waterText: '#55748c', spot: '#8facc7', halo: '#171c21',
  },
} satisfies Record<Theme, Record<string, string>>;

const cls = (...names: string[]): Expr => ['match', ['get', 'class'], names, true, false];
const sub = (...names: string[]): Expr => ['match', ['get', 'subclass'], names, true, false];
const lines: Expr = ['match', ['geometry-type'], ['LineString', 'MultiLineString'], true, false];
const areas: Expr = ['match', ['geometry-type'], ['Polygon', 'MultiPolygon'], true, false];
const all = (...e: Expr[]): Expr => ['all', ...e] as Expr;
/** Line width changes with zoom. Larger base = thicker lines when zoomed in. */
const grow = (base: number, ...stops: (number | Expr)[]) => ['interpolate', ['exponential', base], ['zoom'], ...stops] as Expr;
/** Express lanes are narrower than main lanes. */
const ramp = (line: number, slip: number): Expr => ['case', ['==', ['get', 'ramp'], 1], slip, line];
const NAME: Expr = ['coalesce', ['get', 'name_en'], ['get', 'name:latin'], ['get', 'name']];
const REGULAR = ['Noto Sans Regular'];
const ITALIC = ['Noto Sans Italic'];
const BOLD = ['Noto Sans Bold'];
const src = { source: 'base' } as const;

const SCHOOLS: Spot[] = ['elementary', 'middle', 'high', 'school'];
const named = (...words: string[]) => ['any', ...words.map((word) => ['in', word, ['get', 'name']])];
/** The tiles call every school "school", so the level comes from its name. "school" is left for names that do not
 * tell: K-8, private schools, preschools, academies. A Middle College is a high school on a college campus. */
const LEVEL = ['case',
  named('Elementary', 'Primary'), 'elementary',
  named('Middle College'), 'high',
  named('Middle', 'Junior High', 'Intermediate'), 'middle',
  ['any', named('High School'), ['==', ['slice', ['get', 'name'], -5], ' High']], 'high',
  'school'];
/** Icon for a place in the tiles; an empty string means it is not a landmark. */
const POI: Expr = ['match', ['get', 'subclass'],
  'school', LEVEL,
  ...([
    [['university', 'college'], 'college'], [['park'], 'park'], [['attraction', 'viewpoint'], 'sight'],
    [['museum'], 'museum'], [['zoo', 'aquarium'], 'zoo'], [['theme_park'], 'ride'], [['stadium'], 'stadium'],
    [['mall'], 'mall'], [['supermarket', 'wholesale', 'department_store'], 'market'], [['hospital'], 'hospital'], [['library'], 'library'], [['townhall'], 'hall'],
  ] satisfies [string[], Spot][]).flat(), ''] as unknown as Expr;

/** Kinds with too many small entries only count when the name is well known. */
const KNOWN: Expr = ['match', POI,
  'market', ['match', ['get', 'name'], region.landmarks.chains, true, false],
  'library', ['any', ['in', 'Public Library', ['get', 'name']], ['in', 'Branch Library', ['get', 'name']], ['match', ['get', 'name'], region.landmarks.townLibraries, true, false]],
  true] as unknown as Expr;
/** Lower numbers get their space on the map first. */
const FIRST: Expr = ['+', ['min', ['get', 'rank'], 19], ['match', POI, ['mall', 'college'], 0, ['market', 'hospital'], 20, [...SCHOOLS, 'park'], 40, 60]] as unknown as Expr;

function layers(theme: Theme): LayerSpecification[] {
  const c = PALETTE[theme];
  const halo = { 'text-halo-color': c.halo, 'text-halo-width': 1.4 };
  const spot = { 'text-font': REGULAR, 'text-variable-anchor': ['top', 'left', 'right'], 'text-radial-offset': 0.95, 'text-justify': 'auto', 'text-max-width': 8, 'text-optional': true } as const satisfies SymbolLayerSpecification['layout'];
  const round = { 'line-cap': 'round', 'line-join': 'round' } as const;
  const road = (id: string, filter: Expr, minzoom: number, color: string | Expr, width: Expr): LayerSpecification =>
    ({ id, type: 'line', ...src, 'source-layer': 'transportation', minzoom, filter: all(lines, filter), layout: round, paint: { 'line-color': color, 'line-width': width } });
  const land = (id: string, layer: string, filter: Expr, color: string | Expr, minzoom = 0): LayerSpecification =>
    ({ id, type: 'fill', ...src, 'source-layer': layer, minzoom, filter: all(areas, filter), paint: { 'fill-color': color, 'fill-antialias': false } });
  const shield = (id: string, minzoom: number, network: Expr, name: Expr): LayerSpecification => ({
    id, type: 'symbol', ...src, 'source-layer': 'transportation_name', minzoom, filter: all(lines, ['has', 'ref'], network),
    layout: {
      'icon-image': ['concat', 'shield|', theme, '|', name], 'icon-rotation-alignment': 'viewport', 'icon-padding': 10,
      'symbol-placement': ['step', ['zoom'], 'point', 10, 'line'], 'symbol-spacing': 420,
    },
  });
  const MID = cls('secondary', 'tertiary');
  const MAIN = cls('primary', 'trunk');
  const FAST = cls('motorway');
  return [
    { id: 'background', type: 'background', paint: { 'background-color': c.land } },
    land('homes', 'landuse', cls('residential', 'neighbourhood', 'quarter', 'suburb'), c.homes),
    land('zones', 'landuse', cls('commercial', 'retail', 'industrial', 'school', 'college', 'university', 'hospital'),
      ['match', ['get', 'class'], ['commercial', 'retail'], c.shops, 'industrial', c.works, c.campus], 10),
    land('sand', 'landcover', cls('sand'), c.sand, 9),
    land('wood', 'landcover', cls('wood'), c.wood),
    land('green', 'landcover', sub('park', 'golf_course', 'recreation_ground', 'garden', 'grass', 'meadow'), c.park, 8),
    land('reserve', 'park', cls('national_park', 'nature_reserve', 'State Park', 'County Park', 'state_park', 'county_park'), c.park),
    land('grounds', 'landuse', cls('cemetery', 'pitch', 'playground', 'stadium', 'zoo', 'theme_park'), c.park, 11),
    { id: 'water', type: 'fill', ...src, 'source-layer': 'water', filter: all(areas, ['!=', ['get', 'brunnel'], 'tunnel']), paint: { 'fill-color': c.water } },
    { id: 'stream', type: 'line', ...src, 'source-layer': 'waterway', minzoom: 10, filter: all(lines, ['!=', ['get', 'brunnel'], 'tunnel']), paint: { 'line-color': c.water, 'line-width': grow(1.3, 10, 0.6, 14, 1.6, 18, 6) } },
    land('airfield', 'aeroway', cls('aerodrome', 'apron'), c.airfield),
    { id: 'runway', type: 'line', ...src, 'source-layer': 'aeroway', minzoom: 10, filter: all(lines, cls('runway', 'taxiway')), paint: { 'line-color': c.runway, 'line-width': grow(1.5, 10, ['match', ['get', 'class'], 'runway', 2, 0.4], 17, ['match', ['get', 'class'], 'runway', 50, 14]) } },
    { id: 'building', type: 'fill', ...src, 'source-layer': 'building', minzoom: 14, paint: { 'fill-color': c.building, 'fill-outline-color': c.buildingLine, 'fill-opacity': grow(1, 14, 0, 15, 1) } },
    { id: 'rail', type: 'line', ...src, 'source-layer': 'transportation', minzoom: 12, filter: all(lines, cls('rail', 'transit'), ['!=', ['get', 'brunnel'], 'tunnel']), paint: { 'line-color': c.rail, 'line-width': grow(1.3, 12, 0.6, 16, 1.6, 20, 4) } },
    road('path', cls('path', 'pier'), 14, c.path, grow(1.2, 14, 0.8, 20, 7)),
    // Paths in parking lots are dense; only visible at zoom level
    road('service', cls('service', 'track', 'busway'), 14.5, c.minor, grow(1.55, 14.5, 0.8, 20, 11)),
    road('minor', cls('minor'), 12, ['interpolate', ['linear'], ['zoom'], 12, c.minorFar, 14, c.minor], grow(1.55, 12, 0.7, 13, 1.5, 20, 22)),
    road('mid-edge', MID, 12, c.midEdge, grow(1.4, 12, 2.2, 20, 28)),
    road('main-edge', MAIN, 10, c.mainEdge, grow(1.4, 10, ramp(1.8, 1), 14, ramp(6, 3.6), 20, ramp(34, 22))),
    road('mid', MID, 9, theme === 'light' ? ['interpolate', ['linear'], ['zoom'], 11.5, c.midEdge, 12.5, c.mid] : c.mid, grow(1.4, 9, 0.4, 12, 1.3, 20, 25)),
    road('main', MAIN, 7, theme === 'light' ? ['interpolate', ['linear'], ['zoom'], 9.5, c.mainEdge, 11.5, c.main] : c.main, grow(1.4, 7, 0.5, 10, ramp(1.1, 0.6), 14, ramp(4.4, 2.2), 20, ramp(30, 18))),
    road('fast-edge', FAST, 9, c.fastEdge, grow(1.4, 9, ramp(2.4, 1), 12, ramp(4.4, 2), 14, ramp(7.6, 4), 20, ramp(42, 24))),
    road('fast', FAST, 5, c.fast, grow(1.4, 5, 0.6, 9, ramp(1.5, 0.5), 12, ramp(3, 1), 14, ramp(5.6, 2.4), 20, ramp(36, 20))),
    {
      id: 'water-name', type: 'symbol', ...src, 'source-layer': 'water_name', minzoom: 8, filter: ['match', ['geometry-type'], ['Point', 'MultiPoint'], true, false],
      layout: { 'text-field': NAME, 'text-font': ITALIC, 'text-size': 12, 'text-letter-spacing': 0.08, 'text-max-width': 7 }, paint: { 'text-color': c.waterText },
    },
    {
      id: 'bay-name', type: 'symbol', ...src, 'source-layer': 'water_name', minzoom: 8, filter: lines,
      layout: { 'symbol-placement': 'line', 'symbol-spacing': 600, 'text-field': NAME, 'text-font': ITALIC, 'text-size': 12, 'text-letter-spacing': 0.2 }, paint: { 'text-color': c.waterText },
    },
    {
      id: 'road-name', type: 'symbol', ...src, 'source-layer': 'transportation_name', minzoom: 12,
      filter: all(lines, ['step', ['zoom'], cls('motorway', 'trunk', 'primary'), 13.5, cls('motorway', 'trunk', 'primary', 'secondary', 'tertiary'), 15, cls('motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor')]),
      layout: { 'symbol-placement': 'line', 'symbol-spacing': 380, 'text-field': NAME, 'text-font': REGULAR, 'text-size': grow(1, 13, 10.5, 16, 12.5), 'text-letter-spacing': 0.02, 'text-rotation-alignment': 'map', 'text-padding': 8 },
      paint: { 'text-color': c.road, ...halo },
    },
    // County road numbered CR G4; only displays G4 on signage
    shield('shield-county', 12, ['==', ['slice', ['get', 'ref'], 0, 4], 'CR G'], ['concat', 'county|', ['slice', ['get', 'ref'], 3]]),
    shield('shield-state', 10, all(['match', ['get', 'network'], ['us-state', 'us-highway'], true, false], ['<=', ['length', ['get', 'ref']], 3]), ['concat', ['get', 'network'], '|', ['get', 'ref']]),
    shield('shield-interstate', 8.5, all(['==', ['get', 'network'], 'us-interstate'], ['<=', ['length', ['get', 'ref']], 3]), ['concat', 'us-interstate|', ['get', 'ref']]),
    {
      // Icons come first; a name shows only where there is room for it.
      id: 'place-spot', type: 'symbol', ...src, 'source-layer': 'poi', minzoom: 14,
      filter: all(['has', 'name'], ['!=', POI, ''], KNOWN, ['match', ['get', 'name'], landmarkNames, false, true]),
      layout: {
        ...spot, 'icon-image': ['concat', 'spot|', theme, '|', POI], 'icon-padding': ['interpolate', ['linear'], ['zoom'], 14, 10, 16, 2], 'text-size': 11, 'text-field': ['step', ['zoom'], ['match', POI, SCHOOLS, '', NAME], 14.5, NAME],
        'symbol-sort-key': FIRST,
      },
      paint: { 'text-color': c.spot, ...halo },
    },
    {
      id: 'area-name', type: 'symbol', ...src, 'source-layer': 'place', minzoom: 11.5, maxzoom: 16, filter: ['step', ['zoom'], cls('suburb'), 13, cls('suburb', 'quarter'), 14, cls('suburb', 'quarter', 'neighbourhood')],
      layout: { 'text-field': NAME, 'text-font': REGULAR, 'text-size': grow(1, 11, 10, 15, 12.5), 'text-transform': 'uppercase', 'text-letter-spacing': 0.14, 'text-max-width': 7, 'text-padding': 10, 'symbol-sort-key': ['get', 'rank'] },
      paint: { 'text-color': c.area, ...halo },
    },
    {
      // Trains only. Muni surface stops are named after the crossing and would fill the city.
      id: 'station', type: 'symbol', ...src, 'source-layer': 'poi', minzoom: 12,
      filter: all(['has', 'name'], sub('station', 'halt', 'subway'), cls('railway'), ['!', ['in', 'Street & ', ['get', 'name']]], ['!', ['in', 'Avenue & ', ['get', 'name']]]),
      layout: { ...spot, 'icon-image': `spot|${theme}|station`, 'icon-padding': 6, 'text-size': 11, 'text-field': NAME, 'symbol-sort-key': ['get', 'rank'] },
      paint: { 'text-color': c.spot, ...halo },
    },
    {
      id: 'landmark', type: 'symbol', source: 'landmarks', minzoom: 8.5, filter: ['step', ['zoom'], ['==', ['get', 'level'], 1], 9.5, ['<=', ['get', 'level'], 2], 11.5, true],
      layout: { ...spot, 'icon-image': ['concat', 'spot|', theme, '|', ['get', 'spot']], 'icon-padding': 4, 'text-size': grow(1, 9, 10.5, 14, 12), 'text-field': ['get', 'name'], 'symbol-sort-key': ['get', 'level'] },
      paint: { 'text-color': c.spot, ...halo },
    },
    {
      id: 'town-name', type: 'symbol', ...src, 'source-layer': 'place', minzoom: 9, maxzoom: 15, filter: cls('town', 'village'),
      layout: { 'text-field': NAME, 'text-font': REGULAR, 'text-size': grow(1, 9, 10.5, 13, 15), 'text-max-width': 8, 'text-padding': 6, 'symbol-sort-key': ['get', 'rank'] },
      paint: { 'text-color': c.town, ...halo },
    },
    {
      // After the towns, so that airports keep their place next to them. Only city names go first.
      id: 'airport', type: 'symbol', ...src, 'source-layer': 'aerodrome_label', minzoom: 8.5, filter: all(['has', 'iata'], cls('international')),
      layout: { 'icon-image': `spot|${theme}|plane`, 'text-field': ['step', ['zoom'], ['get', 'iata'], 12, NAME], ...spot, 'text-size': 11.5 },
      paint: { 'text-color': c.spot, ...halo },
    },
    {
      id: 'city-name', type: 'symbol', ...src, 'source-layer': 'place', maxzoom: 14.5, filter: cls('city'),
      layout: {
        'text-field': NAME, 'text-font': ['step', ['get', 'rank'], ['literal', BOLD], 7, ['literal', REGULAR]], 'text-max-width': 8, 'text-padding': 6, 'symbol-sort-key': ['get', 'rank'],
        'text-size': grow(1, 7, ['step', ['get', 'rank'], 13, 7, 10.5], 13, ['step', ['get', 'rank'], 20, 7, 17]),
      },
      paint: { 'text-color': c.city, ...halo },
    },
  ];
}

let tiles: Promise<{ tiles: string[]; maxzoom: number; attribution?: string }> | undefined;

/** Dark and light themes share the same map data; no re-download needed when switching themes. */
async function fetchRich(theme: Theme): Promise<StyleSpecification> {
  tiles ??= fetch(TILES, { signal: AbortSignal.timeout(8000) }).then((r) => {
    if (!r.ok) throw new Error(String(r.status));
    return r.json();
  });
  tiles.catch(() => { tiles = undefined; });
  const { tiles: urls, maxzoom, attribution } = await tiles;
  return { version: 8, glyphs: GLYPHS, sources: { base: { type: 'vector', tiles: urls, maxzoom, attribution }, landmarks: { type: 'geojson', data: landmarks } }, layers: layers(theme) };
}

// Original map styling
const PLAIN_URLS: Record<Theme, string> = {
  light: 'https://tiles.openfreemap.org/styles/positron',
  dark: 'https://tiles.openfreemap.org/styles/dark',
};

// Original dark base map was almost entirely black with unclear street names. Brighten it and align
// with the app's dark panel theme.
const PLAIN_DARK: [RegExp, string, string][] = [
  [/^background$/, 'background-color', '#1c2126'],
  [/^water$/, 'fill-color', '#12161a'],
  [/^waterway$/, 'line-color', '#12161a'],
  [/^(landcover_wood|landuse_park)$/, 'fill-color', '#1f2829'],
  [/^landuse_residential$/, 'fill-color', '#20262c'],
  [/^building$/, 'fill-color', '#252c33'],
  [/^highway_(path|minor)$/, 'line-color', '#313940'],
  [/^highway_(major|motorway)_(inner|subtle)$/, 'line-color', '#414b55'],
  [/^highway_(major|motorway)_casing$/, 'line-color', '#1c2126'],
  [/^highway_name/, 'text-color', '#8d98a3'],
  [/^highway_name/, 'text-halo-color', '#1c2126'],
  [/^place_/, 'text-color', '#b4bec8'],
  [/^place_/, 'text-halo-color', '#1c2126'],
];

function brighten(style: StyleSpecification): StyleSpecification {
  for (const layer of style.layers) {
    const paint = layer.paint as Record<string, unknown> | undefined;
    for (const [id, key, color] of PLAIN_DARK) {
      if (paint && id.test(layer.id) && key.split('-')[0] === { background: 'background', fill: 'fill', line: 'line', symbol: 'text' }[layer.type as string]) paint[key] = color;
    }
  }
  return style;
}

const plain = new Map<Theme, Promise<StyleSpecification>>();

function fetchPlain(theme: Theme): Promise<StyleSpecification> {
  let hit = plain.get(theme);
  if (!hit) {
    hit = fetch(PLAIN_URLS[theme], { signal: AbortSignal.timeout(8000) }).then((r) => {
      if (!r.ok) throw new Error(String(r.status));
      return r.json() as Promise<StyleSpecification>;
    }).then((style) => (theme === 'dark' ? brighten(style) : style));
    plain.set(theme, hit);
    hit.catch(() => plain.delete(theme));
  }
  return hit;
}

export const fetchStyle = (theme: Theme, look: Look) => (look === 'plain' ? fetchPlain(theme) : fetchRich(theme));

/** Fallback solid background when base map fails; icons remain visible and clickable. */
export const blankStyle = (theme: Theme): StyleSpecification => ({
  version: 8,
  sources: {},
  layers: [{ id: 'background', type: 'background', paint: { 'background-color': PALETTE[theme].land } }],
});
