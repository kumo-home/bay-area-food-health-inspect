import 'maplibre-gl/dist/maplibre-gl.css';
import type { FeatureCollection, Point } from 'geojson';
import { AttributionControl, type GeoJSONSource, GeolocateControl, LngLatBounds, type MapLayerMouseEvent, Map as MapLibre, NavigationControl, Popup, setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { spread } from '../lib/places';
import type { Kind, Place } from '../lib/types';
import { type Near, ring } from '../lib/near';
import type { Zips } from '../lib/zips';
import { drawImage, pinId } from './pins';
import { blankStyle, fetchStyle, type Look, type Theme } from './style';
import { t } from '../lib/lang';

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
  /** 鼠标停在哪家店上 */
  hover(key: string | null): void;
}

const BAY: [[number, number], [number, number]] = [[-122.62, 37.2], [-121.75, 38.02]];
const ORDER: Record<Kind, number> = { unknown: 0, pass: 1, conditional_pass: 2, closure: 3 };
const mapText = () => ({
  'NavigationControl.ZoomIn': t('放大', 'Zoom in'),
  'NavigationControl.ZoomOut': t('缩小', 'Zoom out'),
  'GeolocateControl.FindMyLocation': t('显示我的位置', 'Show my location'),
  'GeolocateControl.LocationNotAvailable': t('拿不到位置', 'Location not available'),
  'AttributionControl.ToggleAttribution': t('底图来源', 'Map credits'),
});
/** 按钮的 class -> 上面的哪一句 */
const BUTTONS = {
  'zoom-in': 'NavigationControl.ZoomIn', 'zoom-out': 'NavigationControl.ZoomOut', geolocate: 'GeolocateControl.FindMyLocation', 'attrib-button': 'AttributionControl.ToggleAttribution',
} as const;
const EMPTY: FeatureCollection<Point> = { type: 'FeatureCollection', features: [] };
const NO_ZIPS: Zips = new Map();
const ZIP_TEXT = ['Noto Sans Regular'];
const CREDIT_SEEN = 'creditSeen';
const creditSeen = () => {
  try { return localStorage.getItem(CREDIT_SEEN) !== null; } catch { return false; }
};
const sum = (kind: Kind) => ['+', ['case', ['==', ['get', 'kind'], kind], 1, 0]];

export class MapEngine {
  private map: MapLibre;
  private data = EMPTY;
  private places: Place[] = [];
  private spots = new Map<string, { place: Place; lng: number; lat: number }>();
  private selected: string | null = null;
  private hovered: string | null = null;
  /** 要显示的店还没加载出来，等有了再移过去 */
  private waiting: string | null = null;
  /** 小卡片的内容由 React 画在这里面 */
  readonly card = document.createElement('div');
  private popup = new Popup({ closeButton: false, closeOnClick: false, focusAfterOpen: false, offset: 24, className: 'pin-card', maxWidth: 'none' }).setDOMContent(this.card);
  private carded: string | null = null;
  /** 手机上的卡片要能点，也要整张露出来 */
  private pinned = false;
  private resized = new ResizeObserver(() => this.placeCard());
  private zips = NO_ZIPS;
  private picked: string[] = [];
  private near: Near | null = null;
  /** 正在地图上点选邮编，这时点图标不打开店 */
  private picking = false;
  private creditTimer = 0;
  private theme: Theme;
  private look: Look;
  private on: Handlers;
  private padding: Padding;
  private motion = !matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(container: HTMLElement, theme: Theme, look: Look, padding: Padding, on: Handlers) {
    this.theme = theme;
    this.look = look;
    this.on = on;
    this.padding = padding;
    const map = new MapLibre({
      container, style: blankStyle(theme), bounds: BAY, fitBoundsOptions: { padding },
      minZoom: 7, maxZoom: 18, attributionControl: false, dragRotate: false, pitchWithRotate: false, fadeDuration: 120, locale: mapText(),
    });
    this.map = map;
    this.resized.observe(this.card);
    map.touchZoomRotate.disableRotation();
    map.addControl(new AttributionControl({ compact: true }), 'bottom-right');
    if (creditSeen()) this.foldCredit();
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
    map.on('movestart', (e) => {
      if (!e.originalEvent) return;
      this.on.moved();
      this.foldCredit();
    });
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
        if (!key || this.picking) return;
        this.hover(null);
        this.on.select(key);
      });
      map.on('mousemove', layer, (e) => this.hover(this.keyOf(e)));
      map.on('mouseleave', layer, () => this.hover(null));
    }
    map.on('click', 'clusters', (e) => void this.expand(e));
    map.on('mouseenter', 'clusters', () => this.cursor(true));
    map.on('mouseleave', 'clusters', () => this.cursor(false));
    void this.applyStyle(theme, look);
  }

  setBase(theme: Theme, look: Look) {
    if (theme === this.theme && look === this.look) return;
    this.theme = theme;
    this.look = look;
    void this.applyStyle(theme, look);
  }

  /** MapLibre 只在建按钮时读一次文字，换语言要自己改 */
  relabel() {
    const text = mapText();
    for (const [name, key] of Object.entries(BUTTONS) as [string, keyof typeof text][]) {
      const button = this.map.getContainer().querySelector<HTMLElement>(`.maplibregl-ctrl-${name}`);
      if (!button) continue;
      button.title = text[key];
      button.setAttribute('aria-label', text[key]);
    }
  }

  private async applyStyle(theme: Theme, look: Look) {
    let style = blankStyle(theme);
    try {
      style = await fetchStyle(theme, look);
    } catch {
      this.on.baseMapFailed();
    }
    if (theme !== this.theme || look !== this.look) return;
    this.map.setStyle(style, { diff: false });
    // 底图来源第一次打开时显示 5 秒，之后默认收起，只留 ⓘ。这是 OpenStreetMap 署名指南允许的做法
    if (style.glyphs && !creditSeen()) this.map.once('idle', () => {
      this.creditTimer = window.setTimeout(() => {
        this.foldCredit();
        try { localStorage.setItem(CREDIT_SEEN, '1'); } catch { /* 存不了就每次显示 5 秒 */ }
      }, 5000);
    });
  }

  /** 先标成收起，MapLibre 之后就不会自动展开；点 ⓘ 照样能打开 */
  private foldCredit() {
    const box = this.map.getContainer().querySelector('.maplibregl-ctrl-attrib');
    box?.classList.add('maplibregl-compact');
    box?.classList.remove('maplibregl-compact-show');
    box?.removeAttribute('open');
  }

  setPlaces(places: Place[]) {
    // 连续输入时可能命中完全相同的店。顺序和内容没变就不必让地图重新聚合。
    if (this.places.length === places.length && places.every((p, i) => p === this.places[i])) return;
    this.places = places;
    const points = spread(places);
    this.spots = new Map(points.map((p) => [p.place.key, p]));
    this.data = {
      type: 'FeatureCollection',
      features: points.map(({ place, lng, lat }) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [lng, lat] },
        // 绿圈在聚合里也算通过，单店仍保留当时的牌色和分数。
        properties: { key: place.key, kind: place.passedOn ? 'pass' : place.kind, icon: pinId(place), order: ORDER[place.kind] - (place.passedOn ? 4 : 0) },
      })),
    };
    this.source('places')?.setData(this.data);
    this.drawFocus();
    this.placeCard();
    if (this.waiting && this.spots.has(this.waiting)) this.show(this.waiting);
  }

  setFocus(selected: string | null, hovered: string | null) {
    if (this.waiting !== selected) this.waiting = null;
    this.selected = selected;
    this.hovered = hovered;
    this.drawFocus();
  }

  setZips(zips: Zips | null, picked: string[], picking: boolean) {
    this.zips = zips ?? NO_ZIPS;
    this.picked = picked;
    if (picking !== this.picking) {
      this.picking = picking;
      this.hover(null);
    }
    this.drawZips();
  }

  setNear(near: Near | null) {
    this.near = near;
    this.drawNear();
  }

  private drawNear() {
    const n = this.near;
    this.source('near')?.setData({ type: 'FeatureCollection', features: n ? [
      { type: 'Feature', geometry: { type: 'Polygon', coordinates: [ring(n)] }, properties: {} },
      { type: 'Feature', geometry: { type: 'Point', coordinates: [n.lng, n.lat] }, properties: {} },
    ] : [] });
  }

  setPadding(padding: Padding) {
    this.padding = padding;
    this.reportBounds();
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
    if (this.near) for (const c of ring(this.near)) b.extend(c);
    if (b.isEmpty()) for (const p of this.spots.values()) b.extend([p.lng, p.lat]);
    if (b.isEmpty()) return;
    // 窗口很窄时，面板之间可能一点空都不剩
    const { clientWidth: w, clientHeight: h } = this.map.getContainer();
    const { top, bottom, left, right } = this.padding;
    const padding = left + right < w - 40 && top + bottom < h - 40 ? this.padding : 20;
    this.map.fitBounds(b, { padding, maxZoom: 14, duration: this.motion ? 600 : 0 });
  }

  destroy() {
    clearTimeout(this.creditTimer);
    this.resized.disconnect();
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
    map.addSource('near', { type: 'geojson', data: EMPTY });
    map.addLayer({ id: 'near-area', type: 'fill', source: 'near', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': ink, 'fill-opacity': 0.07 } });
    map.addLayer({ id: 'near-line', type: 'line', source: 'near', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'line-color': ink, 'line-width': 1.5, 'line-opacity': 0.7 } });
    map.addLayer({ id: 'near-dot', type: 'circle', source: 'near', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 6, 'circle-color': ink, 'circle-stroke-width': 3, 'circle-stroke-color': this.theme === 'dark' ? '#1c2126' : '#fff' } });
    this.drawNear();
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

  private hover(key: string | null) {
    this.cursor(!!key);
    this.on.hover(this.picking ? null : key);
  }

  setCard(key: string | null, pinned: boolean) {
    this.carded = key;
    this.pinned = pinned;
    this.placeCard();
  }

  /** 内容读出来以后卡片会变高，要重新摆一次 */
  private placeCard() {
    const p = this.carded ? this.spots.get(this.carded) : undefined;
    if (!p) return void this.popup.remove();
    this.popup.setLngLat([p.lng, p.lat]);
    if (!this.popup.isOpen()) this.popup.addTo(this.map);
    if (!this.pinned) return;
    // 卡片被搜索栏、抽屉或右边的按钮挡住时，把地图挪开一点
    const outer = this.map.getContainer().getBoundingClientRect();
    const c = this.card.getBoundingClientRect();
    if (!c.height) return;
    const { top, bottom } = this.padding;
    const x = Math.min(0, c.left - outer.left - 12) || Math.max(0, c.right - outer.right + 60);
    const y = Math.min(0, c.top - outer.top - top + 20) || Math.max(0, c.bottom - outer.bottom + bottom);
    if (x || y) this.map.panBy([x, y], { duration: this.motion ? 300 : 0 });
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
