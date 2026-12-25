import 'maplibre-gl/dist/maplibre-gl.css';
import type { FeatureCollection, Point } from 'geojson';
import { AttributionControl, type GeoJSONSource, GeolocateControl, LngLatBounds, type MapLayerMouseEvent, Map as MapLibre, NavigationControl, type Offset, Popup, Point as MapPoint, setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { FAN } from '../lib/events';
import { spread } from '../lib/places';
import type { Kind, Place } from '../lib/types';
import { type Near, ring } from '../lib/near';
import type { Zips } from '../lib/zips';
import { Fans } from './fans';
import { Glow, type Shape } from './glow';
import { drawImage, FRAMES, onCards, pinId } from './pins';
import { type LngLat, Spot } from './spot';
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
  /** 地图上的定位按钮拿到了位置 */
  located(at: { lat: number; lng: number }): void;
  /** 用户自己拖动或缩放了地图 */
  moved(): void;
  zip(code: string): void;
  /** 图钉放下了，或者放图钉时点了地图 */
  dropped(at: LngLat): void;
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
const GLOW: Record<Theme, string> = { light: '235, 40, 30', dark: '255, 62, 48' };

/** 卡片放大多少倍。选中时就已经够大，再展开时不变 */
const grown = (open: number) => 1 + 0.25 * Math.min(1, open / FAN.picked);

/** 展开到第几格，开头和结尾慢一点 */
const frameOf = (open: number) => Math.round(open * open * (3 - 2 * open) * FRAMES);

/** 小卡片离展开的图标多远，不挡住后面几张 */
const CLEAR: Offset = { center: [0, 0], top: [0, 38], 'top-left': [0, 38], 'top-right': [0, 38], bottom: [0, -24], 'bottom-left': [0, -24], 'bottom-right': [0, -24], left: [62, 0], right: [-36, 0] };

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
  /** 鼠标在地图上直接停着的店，事件视图里也要展开 */
  private pointed: string | null = null;
  /** 要显示的店还没加载出来，等有了再移过去 */
  private waiting: string | null = null;
  /** 正在展开或收拢的店 */
  private fans: Fans;
  /** 原来的图标已经藏起来、由画大的那份代替的店 */
  private lifted = new Set<string>();
  /** 画过的展开的图 */
  private frames = new Set<string>();
  private mouse = matchMedia('(hover: hover)').matches;
  private glow: Glow;
  /** 地图停稳时眼前的店和聚合圆圈。空的表示正在动，先不画红光 */
  private still: Shape[] = [];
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
  private spot: Spot;
  /** 正在放图钉：图钉先摆在中间，点地图就放到那里 */
  private placing = false;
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
    this.fans = new Fans(this.motion, (key) => !!this.spots.get(key)?.place.event, () => this.drawFocus());
    this.glow = new Glow(map);
    this.spot = new Spot(map, () => {
      // 右边一列是地图按钮，图钉放到下面就不好抓了
      const [left, top, right, bottom] = this.room();
      return [left, top, Math.min(right, container.clientWidth - 76), bottom];
    }, {
      move: (at) => {
        if (this.near) this.near = { ...this.near, ...at };
        this.drawNear();
      },
      drop: (at) => this.on.dropped(at),
    });
    this.resized.observe(this.card);
    map.touchZoomRotate.disableRotation();
    map.addControl(new AttributionControl({ compact: true }), 'bottom-right');
    if (creditSeen()) this.foldCredit();
    // 浏览器只在 https 或本机地址上给位置；手机走局域网 http 打开时，按钮点了也没用，就不放
    if (isSecureContext) {
      const locate = new GeolocateControl({ positionOptions: { enableHighAccuracy: true }, fitBoundsOptions: { maxZoom: 14 } });
      locate.on('error', () => this.on.locateFailed());
      locate.on('geolocate', (e) => this.on.located({ lat: e.coords.latitude, lng: e.coords.longitude }));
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
    map.on('idle', () => this.settle());
    map.on('resize', () => this.unsettle());
    map.on('movestart', (e) => {
      this.unsettle();
      if (!e.originalEvent) return;
      this.on.moved();
      this.foldCredit();
    });
    map.on('click', (e) => {
      if (this.placing) return this.on.dropped({ lng: e.lngLat.lng, lat: e.lngLat.lat });
      if (this.picking) {
        const zip = map.getLayer('zip-area') && map.queryRenderedFeatures(e.point, { layers: ['zip-area'] })[0];
        if (zip) this.on.zip(zip.properties.zip as string);
        return;
      }
      const { key, cluster } = this.at(e.point);
      if (cluster) return;
      // 小卡片收起来，图标不收，鼠标还停在上面
      if (key) this.on.hover(null);
      this.on.select(key);
    });
    // 图标会互相压住，所以每次只认最上面那一家
    map.on('mousemove', (e) => {
      const { key, cluster } = this.at(e.point);
      this.hover(key, cluster);
    });
    map.on('mouseout', () => this.hover(null));
    map.on('click', 'clusters', (e) => { if (this.at(e.point).cluster) void this.expand(e); });
    void this.applyStyle(theme, look);
  }

  setBase(theme: Theme, look: Look) {
    if (theme === this.theme && look === this.look) return;
    this.theme = theme;
    this.look = look;
    void this.applyStyle(theme, look);
  }

  /** 正在地图上选地点，点店的图标不打开店 */
  private get busy() {
    return this.picking || this.placing;
  }

  /** MapLibre 只在建按钮时读一次文字，换语言要自己改 */
  relabel() {
    this.spot.label(t('所选地点。拖动它，或按方向键，换一个地方', 'Selected spot. Drag it or press the arrow keys to move it'));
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
    this.unsettle();
    const points = spread(places);
    this.spots = new Map(points.map((p) => [p.place.key, p]));
    this.data = {
      type: 'FeatureCollection',
      features: points.map(({ place, lng, lat }) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [lng, lat] },
        // 绿圈在聚合里也算通过，单店仍保留当时的牌色和分数。
        properties: { key: place.key, live: !!place.event?.live, kind: place.passedOn ? 'pass' : place.kind, icon: pinId(place), order: ORDER[place.kind] - (place.passedOn ? 4 : 0), ...(place.event && { name: place.name }) },
      })),
    };
    this.source('places')?.setData(this.data);
    this.keepClear();
    if (this.source('places')) this.map.removeFeatureState({ source: 'places' });
    this.lifted.clear();
    this.focus();
    this.placeCard();
    if (this.waiting && this.spots.has(this.waiting)) this.show(this.waiting);
  }

  /** 事件视图放大到有店名时，字不压在别的图标上。平时图标不挤掉底图的地名 */
  private keepClear() {
    if (!this.map.getLayer('pins')) return;
    const events = this.places.some((p) => p.event);
    this.map.setLayoutProperty('pins', 'icon-ignore-placement', events ? ['step', ['zoom'], true, 15, false] : true);
  }

  setFocus(selected: string | null, hovered: string | null) {
    if (this.waiting !== selected) this.waiting = null;
    this.selected = selected;
    this.hovered = hovered;
    this.focus();
  }

  setZips(zips: Zips | null, picked: string[], picking: boolean) {
    this.zips = zips ?? NO_ZIPS;
    this.picked = picked;
    if (picking !== this.picking) {
      this.picking = picking;
      this.hover(null);
      this.unsettle();
    }
    this.drawZips();
  }

  /** placing 不为空就是正在放图钉，数字是要画的半径（英里） */
  setNear(near: Near | null, placing: number | null) {
    if (this.placing !== (placing !== null)) {
      this.placing = placing !== null;
      this.hover(null);
    }
    if (!near && placing !== null) {
      const [left, top, right, bottom] = this.room();
      const { lng, lat } = this.map.unproject([(left + right) / 2, (top + bottom) / 2]);
      near = { lng, lat, label: '', miles: placing, me: false, pin: true };
    }
    this.near = near;
    this.spot.place(near && !near.fixed ? { lng: near.lng, lat: near.lat } : null);
    this.drawNear();
  }

  /** 没有被面板挡住的那一块：左、上、右、下 */
  private room(): [number, number, number, number] {
    const { clientWidth: w, clientHeight: h } = this.map.getContainer();
    const { top, bottom, left, right } = this.padding;
    return [left, top, Math.max(left, w - right), Math.max(top, h - bottom)];
  }

  /** 图钉刚放在眼前，圆的大小也合适，就不动地图，免得一松手画面就跳 */
  private pinInView(): boolean {
    const n = this.near;
    if (!n?.pin) return false;
    const [left, top, right, bottom] = this.room();
    const { x, y } = this.map.project([n.lng, n.lat]);
    const r = Math.abs(this.map.project(ring(n)[0]!).x - x);
    return x >= left - 1 && x <= right + 1 && y >= top - 1 && y <= bottom + 1 && r >= 40 && r * 2 <= Math.min(right - left, bottom - top) * 1.1;
  }

  private drawNear() {
    const n = this.near;
    this.source('near')?.setData({ type: 'FeatureCollection', features: n ? [
      { type: 'Feature', geometry: { type: 'Polygon', coordinates: [ring(n)] }, properties: {} },
      ...(n.fixed ? [{ type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: [n.lng, n.lat] }, properties: {} }] : []),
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
    if (this.pinInView()) return;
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
    this.map.fitBounds(b, { padding, maxZoom: this.near?.fixed ? 17.5 : 14, duration: this.motion ? 600 : 0 });
  }

  destroy() {
    clearTimeout(this.creditTimer);
    this.fans.stop();
    this.spot.cancel();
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
      type: 'geojson', data: this.data, promoteId: 'key', cluster: true, clusterRadius: 34, clusterMaxZoom: 12,
      clusterProperties: { red: sum('closure'), yellow: sum('conditional_pass'), green: sum('pass') },
    });
    this.unsettle();
    this.glow.setColor(GLOW[this.theme]);
    const ink = this.theme === 'dark' ? '#fff' : '#14191e';
    map.addSource('zips', { type: 'geojson', data: EMPTY });
    map.addSource('zip-names', { type: 'geojson', data: EMPTY });
    map.addLayer({ id: 'zip-area', type: 'fill', source: 'zips', paint: { 'fill-color': ink, 'fill-opacity': ['case', ['get', 'on'], 0.1, 0] } });
    map.addLayer({
      id: 'zip-line', type: 'line', source: 'zips', layout: { 'line-join': 'round', 'line-sort-key': ['case', ['get', 'on'], 1, 0] },
      paint: { 'line-color': ink, 'line-width': ['case', ['get', 'on'], 2, 1], 'line-opacity': ['case', ['get', 'on'], 0.9, 0.35] },
    });
    map.addSource('near', { type: 'geojson', data: EMPTY });
    map.addLayer({ id: 'near-area', type: 'fill', source: 'near', paint: { 'fill-color': ink, 'fill-opacity': 0.07 } });
    map.addLayer({ id: 'near-line', type: 'line', source: 'near', paint: { 'line-color': ink, 'line-width': 1.5, 'line-opacity': 0.7 } });
    map.addLayer({ id: 'near-dot', type: 'circle', source: 'near', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 6, 'circle-color': ink, 'circle-stroke-width': 2.5, 'circle-stroke-color': this.theme === 'dark' ? '#14191e' : '#fff' } });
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
      id: 'glow', type: 'circle', source: 'places', filter: ['all', ['!', ['has', 'point_count']], ['get', 'live']],
      // 不动的底光。要呼吸时，亮的那一层由 glow.ts 另外画
      paint: { 'circle-color': `rgb(${GLOW[this.theme]})`, 'circle-blur': 0.75, 'circle-radius': this.motion ? 26 : 29, 'circle-opacity': this.motion ? 0.45 : 0.65 },
    });
    map.addLayer({
      id: 'pins', type: 'symbol', source: 'places', filter: ['!', ['has', 'point_count']],
      layout: { 'icon-image': ['get', 'icon'], 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-padding': 0, 'symbol-sort-key': ['get', 'order'] },
    });
    this.keepClear();
    map.addLayer({
      id: 'focus-ring', type: 'circle', source: 'focus',
      filter: ['!', ['get', 'cards']], // 卡片展开已经够明显，不用再垫灰圈
      paint: { 'circle-radius': 24, 'circle-color': this.theme === 'dark' ? '#fff' : '#14191e', 'circle-opacity': 0.16 },
    });
    map.addLayer({
      id: 'focus', type: 'symbol', source: 'focus',
      layout: { 'icon-image': ['get', 'icon'], 'icon-size': ['get', 'size'], 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'symbol-sort-key': ['get', 'open'] },
    });
    // 底图没加载出来时没有字体，就不写邮编号码
    if (map.getStyle().glyphs) {
      map.addLayer({
        id: 'zip-names', type: 'symbol', source: 'zip-names',
        layout: { 'text-field': ['get', 'zip'], 'text-font': ZIP_TEXT, 'text-size': 13, 'symbol-sort-key': ['case', ['get', 'on'], 0, 1] },
        paint: { 'text-color': ink, 'text-halo-color': this.theme === 'dark' ? '#1c2126' : '#fff', 'text-halo-width': 1.5 },
      }, 'clusters');
    }
    // 事件视图：放大后图标下面写店名，问题类型看图标就够。挤不下的不写，图标都在
    if (map.getStyle().glyphs) {
      map.addLayer({
        id: 'event-names', type: 'symbol', source: 'places', minzoom: 15, filter: ['all', ['!', ['has', 'point_count']], ['has', 'name']],
        layout: {
          'text-field': ['get', 'name'],
          'text-font': ZIP_TEXT, 'text-size': 12, 'text-anchor': 'top', 'text-offset': [0, 1.9], 'text-padding': 0, 'text-max-width': 12, 'text-line-height': 1.3, 'symbol-sort-key': ['-', ['get', 'order']],
        },
        paint: { 'text-color': ink, 'text-halo-color': this.theme === 'dark' ? '#1c2126' : '#fff', 'text-halo-width': 1.5 },
      }, 'pins');
    }
    this.drawZips();
    this.lifted.clear();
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
    const shade = this.picking ? 0.3 : 1;
    if (this.map.getLayer('clusters')) this.map.setPaintProperty('clusters', 'icon-opacity', shade);
    if (this.map.getLayer('pins')) this.map.setPaintProperty('pins', 'icon-opacity', ['case', ['boolean', ['feature-state', 'lifted'], false], 0, shade]);
    if (this.map.getLayer('glow')) this.map.setLayoutProperty('glow', 'visibility', this.picking ? 'none' : 'visible');
    this.cursor(false);
  }

  private cursor(over: boolean) {
    this.map.getCanvas().style.cursor = over || this.busy ? 'pointer' : '';
  }

  /** 选中的和鼠标停着的店要画大一点。事件视图里的卡片用一小段动画展开，离开时收拢 */
  private focus() {
    const now = new Map<string, number>();
    // 选中的只展开一部分，鼠标停上去再全展开。没有鼠标的设备上直接全展开
    if (this.selected && this.spots.has(this.selected)) now.set(this.selected, this.mouse && this.spots.get(this.selected)!.place.event ? FAN.picked : 1);
    for (const key of [this.hovered, this.pointed]) if (key && this.spots.has(key)) now.set(key, 1);
    for (const key of this.fans.open.keys()) if (!this.spots.has(key)) this.fans.open.delete(key);
    this.fans.aim(now);
  }

  private drawFocus() {
    const source = this.source('focus');
    if (!source) return;
    source.setData({ ...EMPTY, features: [...this.fans.open].map(([key, open]) => {
      const { place, lng, lat } = this.spots.get(key)!;
      const frame = frameOf(open);
      const icon = pinId(place, frame);
      if (!this.map.hasImage(icon)) this.map.addImage(icon, drawImage(icon)!, { pixelRatio: 2 });
      if (place.event && frame) this.frames.add(icon);
      return { type: 'Feature', geometry: { type: 'Point', coordinates: [lng, lat] }, properties: { key, icon, cards: !!place.event, open, size: place.event ? grown(open) : 1.25 } };
    }) });
    // 都收拢了就丢掉展开的图，看过很多家店也不占内存
    if (!this.fans.open.size) {
      for (const icon of this.frames) if (this.map.hasImage(icon)) this.map.removeImage(icon);
      this.frames.clear();
    }
    // 画大的那份时把原来的藏起来，不然展开的卡片缝里会露出没展开的
    const up = new Set([...this.fans.open].filter(([key, open]) => open > 0.2 && this.spots.get(key)?.place.event).map(([key]) => key));
    for (const key of new Set([...up, ...this.lifted])) if (up.has(key) !== this.lifted.has(key)) this.map.setFeatureState({ source: 'places', id: key }, { lifted: up.has(key) });
    this.lifted = up;
    this.drawGlow();
  }

  /** 地图停稳了：记下眼前的图标，画上会呼吸的红光 */
  private settle() {
    const layers = ['pins', 'clusters'].filter((l) => this.map.getLayer(l));
    // 眼前没有要发红光的店，就不用找其他图标
    const any = this.motion && !this.picking && !!this.map.getLayer('glow') && this.map.queryRenderedFeatures({ layers: ['glow'] }).length > 0;
    this.still = !any ? [] : this.map.queryRenderedFeatures({ layers }).map((f) => {
      const { key, icon, red, yellow, green, point_count: n } = f.properties as Record<string, string>;
      const spot = key ? this.spots.get(key) : undefined;
      const { x, y } = this.map.project(spot ?? ((f.geometry as Point).coordinates as [number, number]));
      return { key, x, y, size: 1, icon: icon ?? ['cluster', red, yellow, green, n].join('|') };
    });
    this.drawGlow();
  }

  private unsettle() {
    this.still = [];
    this.glow.hide();
  }

  private drawGlow() {
    const lit = this.still.filter((s) => s.key && this.spots.get(s.key)?.place.event?.live);
    // 展开着的那家用展开后的样子
    this.glow.draw(lit, this.still.map((s) => {
      const open = s.key ? this.fans.open.get(s.key) : undefined;
      const place = s.key ? this.spots.get(s.key)?.place : undefined;
      return open && place?.event ? { ...s, icon: pinId(place, frameOf(open)), size: grown(open) } : s;
    }));
  }

  /** 这一点上最上面的是哪家店，还是区域圆圈 */
  private at(point: MapPoint): { key: string | null; cluster: boolean } {
    const layers = ['focus', 'pins', 'clusters'].filter((l) => this.map.getLayer(l));
    for (const f of this.busy ? [] : this.map.queryRenderedFeatures(point, { layers })) {
      if (f.layer.id === 'clusters') return { key: null, cluster: true };
      const key = f.properties.key as string;
      const spot = this.spots.get(key);
      if (!spot) continue;
      if (!spot.place.event) return { key, cluster: false };
      const open = this.fans.open.get(key) ?? 0;
      const center = this.map.project([spot.lng, spot.lat]);
      if (onCards(spot.place, point.x - center.x, point.y - center.y, open, grown(open))) return { key, cluster: false };
    }
    return { key: null, cluster: false };
  }

  private hover(key: string | null, cluster = false) {
    this.cursor(!!key || cluster);
    this.on.hover(key);
    const pointed = this.mouse && key && this.spots.get(key)?.place.event ? key : null;
    if (pointed === this.pointed) return;
    this.pointed = pointed;
    this.focus();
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
    this.popup.setOffset(p.place.event ? CLEAR : 24);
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
    if (!f || this.busy) return;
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
