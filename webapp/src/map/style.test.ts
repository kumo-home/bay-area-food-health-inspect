import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { afterEach, describe, expect, it, vi } from 'vitest';

const REGIONS = { bay: () => import('../regions/bay'), seattle: () => import('../regions/seattle') };

afterEach(() => {
  vi.doUnmock('#region');
  vi.resetModules();
  vi.unstubAllGlobals();
});

// MapLibre draws nothing at all when one layer is invalid, and each region brings its own place names.
describe('own base map', () => {
  it.each((['bay', 'seattle'] as const).flatMap((name) => (['light', 'dark'] as const).map((theme) => [name, theme] as const)))('%s, %s: every layer is valid', async (name, theme) => {
    vi.resetModules();
    vi.doMock('#region', REGIONS[name]);
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ tiles: ['https://tiles.example/{z}/{x}/{y}.pbf'], maxzoom: 14, attribution: '' })));
    const { fetchStyle } = await import('./style');
    expect(validateStyleMin(await fetchStyle(theme, 'rich')).map((e) => e.message)).toEqual([]);
  });
});
