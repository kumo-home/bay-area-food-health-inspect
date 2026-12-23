import 'maplibre-gl/dist/maplibre-gl.css';
import type { FeatureCollection, Point } from 'geojson';
import { AttributionControl, type GeoJSONSource, GeolocateControl, LngLatBounds, type MapLayerMouseEvent, Map as MapLibre, NavigationControl, Popup, setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { spread } from '../lib/places';
import type { Kind, Place } from '../lib/types';
import type { Zips } from '../lib/zips';
import { drawImage, pinId } from './pins';
import { blankStyle, fetchStyle, type Theme } from './style';

setWorkerUrl(workerUrl);

export type Bounds = [west: number, south: number, east: number, north: number];
export interface Padding { top: number; bottom: number; left: number; right: number }
export interface Handlers {
  select(key: string | null): void;
  bounds(b: Bounds): void;
  baseMapFailed(): void;
  locateFailed(): void;
  /** 用户自己拖动或缩放了地图 */
  moved(): void;
  zip(code: string): void;
}

const BAY: [[number, number], [number, number]] = [[-122.62, 37.2], [-121.75, 38.02]];
const ORDER: Record<Kind, number> = { unknown: 0, pass: 1, conditional_pass: 2, closure: 3 };
const TEXT = {
  'NavigationControl.ZoomIn': '放大',
  'NavigationControl.ZoomOut': '缩小',
  'GeolocateControl.FindMyLocation': '显示我的位置',
  'GeolocateControl.LocationNotAvailable': '拿不到位置',
  'AttributionControl.ToggleAttribution': '底图来源',
};
const EMPTY: FeatureCollection<Point> = { type: 'FeatureCollection', features: [] };
const NO_ZIPS: Zips = new Map();
const ZIP_TEXT = ['Noto Sans Regular'];
const sum = (kind: Kind) => ['+', ['case', ['==', ['get', 'kind'], kind], 1, 0]];

export class MapEngine {
  private map: MapLibre;
  private data = EMPTY;
  private spots = new Map<string, { place: Place; lng: number; lat: number }>();
  private selected: string | null = null;
  private hovered: string | null = null;
  /** 要显示的店还没加载出来，等有了再移过去 */
  private waiting: string | null = null;
  private popup = new Popup({ closeButton: false, closeOnClick: false, offset: 20, className: 'pin-tip', maxWidth: '260px' });
  private zips = NO_ZIPS;
  private picked: string[] = [];
  /** 正在地图上点选邮编，这时点图标不打开店 */
  private picking = false;
  private theme: Theme;
  private on: Handlers;
  private padding: Padding;
  private motion = !matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(container: HTMLElement, theme: Theme, padding: Padding, on: Handlers) {
    this.theme = theme;
    this.on = on;
    this.padding = padding;
    const map = new MapLibre({
      container, style: blankStyle(theme), bounds: BAY, fitBoundsOptions: { padding },
      minZoom: 7, maxZoom: 18, attributionControl: false, dragRotate: false, pitchWithRotate: false, fadeDuration: 120, locale: TEXT,
    });
    this.map = map;
    map.touchZoomRotate.disableRotation();
    map.addControl(new AttributionControl({ compact: true }), 'bottom-right');
    // 浏览器只在 https 或本机地址上给位置；手机走局域网 http 打开时，按钮点了也没用，就不放
    if (isSecureContext) {
      const locate = new GeolocateControl({ positionOptions: { enableHighAccuracy: true }, fitBoundsOptions: { maxZoom: 14 } });
      locate.on('error', () => this.on.locateFailed());
      map.addControl(locate, 'bottom-right');
    }
    map.addControl(new NavigationControl({ showCompass: false }), 'bottom-right');
    map.setMissingStyleImageResolver((id) => {
      const image = drawImage(id);
      if (image && !map.hasImage(id)) map.addImage(id, image, { pixelRatio: 2 });
    });
    map.on('style.load', () => this.addLayers());
    map.on('moveend', () => this.reportBounds());
    map.on('load', () => this.reportBounds());
    map.on('movestart', (e) => { if (e.originalEvent) this.on.moved(); });
    map.on('click', (e) => {
      if (this.picking) {
        const zip = map.getLayer('zip-area') && map.queryRenderedFeatures(e.point, { layers: ['zip-area'] })[0];
        if (zip) this.on.zip(zip.properties.zip as string);
        return;
      }
      const layers = ['focus', 'pins', 'clusters'].filter((l) => map.getLayer(l));
      if (!map.queryRenderedFeatures(e.point, { layers }).length) this.on.select(null);
    });
    for (const layer of ['pins', 'focus']) {
      map.on('click', layer, (e) => {
        const key = this.keyOf(e);
        if (key && !this.picking) this.on.select(key);
      });
      map.on('mousemove', layer, (e) => this.tip(this.keyOf(e)));
      map.on('mouseleave', layer, () => this.tip(null));
    }
    map.on('click', 'clusters', (e) => void this.expand(e));
    map.on('mouseenter', 'clusters', () => this.cursor(true));
    map.on('mouseleave', 'clusters', () => this.cursor(false));
    void this.applyStyle(theme);
  }

  setTheme(theme: Theme) {
    if (theme === this.theme) return;
    this.theme = theme;
    void this.applyStyle(theme);
  }

  private async applyStyle(theme: Theme) {
    let style = blankStyle(theme);
    try {
      style = await fetchStyle(theme);
    } catch {
      this.on.baseMapFailed();
    }
    if (theme === this.theme) this.map.setStyle(style, { diff: false });
  }

  setPlaces(places: Place[]) {
    const points = spread(places);
    this.spots = new Map(points.map((p) => [p.place.key, p]));
    this.data = {
      type: 'FeatureCollection',
      features: points.map(({ place, lng, lat }) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [lng, lat] },
        properties: { key: place.key, kind: place.kind, icon: pinId(place), order: ORDER[place.kind] - (place.passedOn ? 4 : 0) },
      })),
    };
    this.source('places')?.setData(this.data);
    this.drawFocus();
    if (this.waiting && this.spots.has(this.waiting)) this.show(this.waiting);
  }

  setFocus(selected: string | null, hovered: string | null) {
    this.selected = selected;
    this.hovered = hovered;
    this.drawFocus();
  }

  setZips(zips: Zips | null, picked: string[], picking: boolean) {
    this.zips = zips ?? NO_ZIPS;
    this.picked = picked;
    if (picking !== this.picking) {
      this.picking = picking;
      this.tip(null);
    }
    this.drawZips();
  }

  setPadding(padding: Padding) {
    this.padding = padding;
  }

  show(key: string) {
    const p = this.spots.get(key);
    this.waiting = p ? null : key;
    if (!p) return;
    const pad = this.padding;
    const { x, y } = this.map.project([p.lng, p.lat]);
    const { clientWidth: w, clientHeight: h } = this.map.getContainer();
    const visible = x > pad.left && x < w - pad.right && y > pad.top && y < h - pad.bottom;
    const zoom = this.map.getZoom();
    // 已经看得清就不动地图
    if (visible && zoom >= 12.5) return;
    this.map.easeTo({ center: [p.lng, p.lat], zoom: Math.max(zoom, 14), offset: [(pad.left - pad.right) / 2, (pad.top - pad.bottom) / 2], duration: this.motion ? 550 : 0 });
  }

  fit() {
    const b = new LngLatBounds();
    // 选了邮编就看整个边界，店都在里面
    for (const code of this.picked) {
      const box = this.zips.get(code)?.box;
      if (box) b.extend(box);
    }
    if (b.isEmpty()) for (const p of this.spots.values()) b.extend([p.lng, p.lat]);
    if (b.isEmpty()) return;
    // 窗口很窄时，面板之间可能一点空都不剩
    const { clientWidth: w, clientHeight: h } = this.map.getContainer();
    const { top, bottom, left, right } = this.padding;
    const padding = left + right < w - 40 && top + bottom < h - 40 ? this.padding : 20;
    this.map.fitBounds(b, { padding, maxZoom: 14, duration: this.motion ? 600 : 0 });
  }

  destroy() {
    this.map.remove();
  }

  private source(id: string) {
    return this.map.getSource<GeoJSONSource>(id);
  }

  private addLayers() {
    const map = this.map;
    if (map.getSource('places')) return;
    map.addSource('places', {
      type: 'geojson', data: this.data, cluster: true, clusterRadius: 34, clusterMaxZoom: 12,
      clusterProperties: { red: sum('closure'), yellow: sum('conditional_pass'), green: sum('pass') },
    });
    const ink = this.theme === 'dark' ? '#fff' : '#14191e';
    map.addSource('zips', { type: 'geojson', data: EMPTY });
    map.addSource('zip-names', { type: 'geojson', data: EMPTY });
    map.addLayer({ id: 'zip-area', type: 'fill', source: 'zips', paint: { 'fill-color': ink, 'fill-opacity': ['case', ['get', 'on'], 0.1, 0] } });
    map.addLayer({
      id: 'zip-line', type: 'line', source: 'zips', layout: { 'line-join': 'round', 'line-sort-key': ['case', ['get', 'on'], 1, 0] },
      paint: { 'line-color': ink, 'line-width': ['case', ['get', 'on'], 2, 1], 'line-opacity': ['case', ['get', 'on'], 0.9, 0.35] },
    });
    map.addSource('focus', { type: 'geojson', data: EMPTY });
    map.addLayer({
      id: 'clusters', type: 'symbol', source: 'places', filter: ['has', 'point_count'],
      layout: {
        'icon-image': ['concat', 'cluster|', ['get', 'red'], '|', ['get', 'yellow'], '|', ['get', 'green'], '|', ['get', 'point_count']],
        'icon-allow-overlap': true, 'icon-ignore-placement': true,
      },
    });
    map.addLayer({
      id: 'pins', type: 'symbol', source: 'places', filter: ['!', ['has', 'point_count']],
      layout: { 'icon-image': ['get', 'icon'], 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'symbol-sort-key': ['get', 'order'] },
    });
    map.addLayer({
      id: 'focus-ring', type: 'circle', source: 'focus',
      paint: { 'circle-radius': 24, 'circle-color': this.theme === 'dark' ? '#fff' : '#14191e', 'circle-opacity': 0.16 },
    });
    map.addLayer({
      id: 'focus', type: 'symbol', source: 'focus',
      layout: { 'icon-image': ['get', 'icon'], 'icon-size': 1.25, 'icon-allow-overlap': true, 'icon-ignore-placement': true },
    });
    // 底图没加载出来时没有字体，就不写邮编号码
    if (map.getStyle().glyphs) {
      map.addLayer({
        id: 'zip-names', type: 'symbol', source: 'zip-names',
        layout: { 'text-field': ['get', 'zip'], 'text-font': ZIP_TEXT, 'text-size': 13, 'symbol-sort-key': ['case', ['get', 'on'], 0, 1] },
        paint: { 'text-color': ink, 'text-halo-color': this.theme === 'dark' ? '#1c2126' : '#fff', 'text-halo-width': 1.5 },
      }, 'clusters');
    }
    this.drawZips();
    this.drawFocus();
  }

  /** 平时只画选中的，点选时画出全部 */
  private drawZips() {
    const on = new Set(this.picked);
    const shown = [...this.zips].filter(([code]) => this.picking || on.has(code));
    this.source('zips')?.setData({ type: 'FeatureCollection', features: shown.map(([code, z]) => ({ ...z.feature, properties: { zip: code, on: on.has(code) } })) });
    this.source('zip-names')?.setData({ ...EMPTY, features: shown.map(([code, { feature: f }]) => ({
      type: 'Feature', geometry: { type: 'Point', coordinates: [f.properties.x, f.properties.y] }, properties: { zip: code, on: on.has(code) },
    })) });
    // 点选时店的图标变淡，不挡邮编号码
    for (const layer of ['clusters', 'pins']) if (this.map.getLayer(layer)) this.map.setPaintProperty(layer, 'icon-opacity', this.picking ? 0.3 : 1);
    this.cursor(false);
  }

  private cursor(over: boolean) {
    this.map.getCanvas().style.cursor = over || this.picking ? 'pointer' : '';
  }

  private drawFocus() {
    const keys = new Set([this.selected, this.hovered]);
    this.source('focus')?.setData({ ...EMPTY, features: [...keys].flatMap((key) => {
      const p = key ? this.spots.get(key) : undefined;
      return p ? [{ type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: [p.lng, p.lat] }, properties: { key: p.place.key, icon: pinId(p.place) } }] : [];
    }) });
  }

  private keyOf(e: MapLayerMouseEvent): string | null {
    return (e.features?.[0]?.properties.key as string | undefined) ?? null;
  }

  private tip(key: string | null) {
    const p = key ? this.spots.get(key) : undefined;
    this.cursor(!!p);
    if (!p || this.picking) return void this.popup.remove();
    // 店名来自外部数据，只用 textContent
    const box = document.createElement('div');
    const name = document.createElement('strong');
    name.textContent = p.place.name;
    const line = document.createElement('span');
    line.textContent = p.place.summary;
    box.append(name, line);
    this.popup.setLngLat([p.lng, p.lat]).setDOMContent(box).addTo(this.map);
  }

  private async expand(e: MapLayerMouseEvent) {
    const f = e.features?.[0];
    if (!f || this.picking) return;
    const zoom = await this.source('places')!.getClusterExpansionZoom(f.properties.cluster_id as number);
    this.map.easeTo({ center: (f.geometry as Point).coordinates as [number, number], zoom: Math.max(zoom, this.map.getZoom() + 1), duration: this.motion ? 450 : 0 });
  }

  private reportBounds() {
    // 只算没有被面板挡住的那一块
    const { clientWidth: w, clientHeight: h } = this.map.getContainer();
    const a = this.map.unproject([this.padding.left, h - this.padding.bottom]);
    const b = this.map.unproject([w - this.padding.right, this.padding.top]);
    this.on.bounds([a.lng, a.lat, b.lng, b.lat]);
  }
}
