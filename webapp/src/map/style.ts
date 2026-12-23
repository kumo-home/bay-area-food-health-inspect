import type { StyleSpecification } from 'maplibre-gl';

export type Theme = 'light' | 'dark';

const URLS: Record<Theme, string> = {
  light: 'https://tiles.openfreemap.org/styles/positron',
  dark: 'https://tiles.openfreemap.org/styles/dark',
};

// 原版深色底图几乎全黑，路名也看不清。这里提亮，并和页面的深色面板统一
const DARK: [RegExp, string, string][] = [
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
    for (const [id, key, color] of DARK) {
      if (paint && id.test(layer.id) && key.split('-')[0] === { background: 'background', fill: 'fill', line: 'line', symbol: 'text' }[layer.type as string]) paint[key] = color;
    }
  }
  return style;
}

const cache = new Map<Theme, Promise<StyleSpecification>>();

export function fetchStyle(theme: Theme): Promise<StyleSpecification> {
  let hit = cache.get(theme);
  if (!hit) {
    hit = fetch(URLS[theme], { signal: AbortSignal.timeout(8000) }).then((r) => {
      if (!r.ok) throw new Error(String(r.status));
      return r.json() as Promise<StyleSpecification>;
    }).then((style) => (theme === 'dark' ? brighten(style) : style));
    cache.set(theme, hit);
    hit.catch(() => cache.delete(theme));
  }
  return hit;
}

/** 底图连不上时用的纯色背景，图标照样能看能点 */
export const blankStyle = (theme: Theme): StyleSpecification => ({
  version: 8,
  sources: {},
  layers: [{ id: 'background', type: 'background', paint: { 'background-color': theme === 'dark' ? '#1c2126' : '#eceff1' } }],
});
