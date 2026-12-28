import 'maplibre-gl/dist/maplibre-gl.css';
import * as region from '#region';
import type { FeatureCollection, Point } from 'geojson';
import { AttributionControl, type GeoJSONSource, type ExpressionSpecification, GeolocateControl, LngLatBounds, type MapLayerMouseEvent, Map as MapLibre, NavigationControl, type Offset, Popup, Point as MapPoint, setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { FAN } from '../lib/events';
import { spread } from '../lib/places';
import type { Kind, Place, Sign } from '../lib/types';
import { type Near, ring } from '../lib/near';
import type { Zips } from '../lib/zips';
import { Fans } from './fans';
import { Glow, type Shape } from './glow';
import { clusterId, drawImage, FRAMES, onCards, pinId, RING, ringTone } from './pins';
import { stacks } from './stacks';
import { type LngLat, Spot } from './spot';
import { blankStyle, fetchStyle, type Look, type Theme } from './style';
import { t } from '../lib/lang';

setWorkerUrl(workerUrl);

export type Bounds = [west: number, south: number, east: number, north: number];
export interface Padding { top: number; bottom: number; left: number; right: number }
export interface Handlers {
  select(key: string | null): void;
  /** Clicked a marker that stands for several shops at one address; null: clicked elsewhere */
  stack(key: string | null): void;
  bounds(b: Bounds): void;
  baseMapFailed(): void;
  locateFailed(): void;
  /** The location button on the map now has a position. */
  located(at: { lat: number; lng: number }): void;
  /** User manually panned or zoomed the map */
  moved(): void;
  zip(code: string): void;
  /** Pin placed, or pin placed while clicking the map */
  dropped(at: LngLat): void;
  /** Mouse over a restaurant */
  hover(key: string | null): void;
}

const ORDER: Record<Kind, number> = { unknown: 0, pass: 1, noted: 1.5, conditional_pass: 2, unsatisfactory: 2, closure: 3 };
const SIGN_ORDER: Record<Sign, number> = { none: 0, excellent: 0.2, good: 0.4, okay: 0.6, improve: 0.8 };
/** Which icon lies on top where they overlap */
const orderOf = (p: Place) => (p.sign ? SIGN_ORDER[p.sign] + (p.alert ? 1 : 0) : ORDER[p.kind] - (p.passedOn || p.old ? 4 : 0));
/** Rated maps show every shop, so groups stay together until the streets are close enough to tell them apart. */
const GROUP_UNTIL = region.rated ? 14 : 12;
/** Shops closer than this, in pixels, form one group. A phone shows a whole rated county on a small map, where
 * more and smaller groups would cover the city names and each other. */
const groupRadius = (phone: boolean) => (region.rated && phone ? 52 : 34);
const mapText = () => ({
  'NavigationControl.ZoomIn': t('放大', 'Zoom in'),
  'NavigationControl.ZoomOut': t('缩小', 'Zoom out'),
  'GeolocateControl.FindMyLocation': t('显示我的位置', 'Show my location'),
  'GeolocateControl.LocationNotAvailable': t('拿不到位置', 'Location not available'),
  'AttributionControl.ToggleAttribution': t('底图来源', 'Map credits'),
});
/** Button class -> Which line above? */
const BUTTONS = {
  'zoom-in': 'NavigationControl.ZoomIn', 'zoom-out': 'NavigationControl.ZoomOut', geolocate: 'GeolocateControl.FindMyLocation', 'attrib-button': 'AttributionControl.ToggleAttribution',
} as const;
const GLOW: Record<Theme, string> = { light: '235, 40, 30', dark: '255, 62, 48' };

/** Zoom level for cards. Large enough when selected; stays the same when expanded. */
const grown = (open: number) => 1 + 0.25 * Math.min(1, open / FAN.picked);

/** Expand to which grid? Slow down at the start and end. */
const frameOf = (open: number) => Math.round(open * open * (3 - 2 * open) * FRAMES);

/** How far should the mini-card be from the expand icon so it doesn't overlap with the cards behind? */
const CLEAR: Offset = { center: [0, 0], top: [0, 38], 'top-left': [0, 38], 'top-right': [0, 38], bottom: [0, -24], 'bottom-left': [0, -24], 'bottom-right': [0, -24], left: [62, 0], right: [-36, 0] };

const EMPTY: FeatureCollection<Point> = { type: 'FeatureCollection', features: [] };
const NO_ZIPS: Zips = new Map();
const ZIP_TEXT = ['Noto Sans Regular'];
const CREDIT_SEEN = 'creditSeen';
const creditSeen = () => {
  try { return localStorage.getItem(CREDIT_SEEN) !== null; } catch { return false; }
};
/** How many places of each ring color a feature stands for: c0, c1, … in the order of RING */
const countsOf = (places: Place[]) => RING.map((tone) => places.filter((p) => ringTone(p) === tone).length);
const total = (name: string) => ['+', ['coalesce', ['get', name], 0]];
const COUNTS = RING.map((_, i) => `c${i}`);
/** Same as clusterId() in pins.ts. Seen from afar nearly every group holds a warning, so the dot says something
 * only once groups are small. */
const DOTS_FROM = 12;
const CLUSTER = ['cluster|', ...COUNTS.flatMap((c) => [['get', c], '|']), ['get', 'n']];
const CLUSTER_ICON = ['step', ['zoom'], ['concat', ...CLUSTER], DOTS_FROM, ['concat', ...CLUSTER, ['case', ['>', ['get', 'warn'], 0], '|!', '']]] as unknown as ExpressionSpecification;

export class MapEngine {
  private map: MapLibre;
  private data = EMPTY;
  private places: Place[] = [];
  private spots = new Map<string, { place: Place; lng: number; lat: number }>();
  /** Rated maps: markers that stand for several shops at one address */
  private stacked = new Map<string, { lng: number; lat: number }>();
  private selected: string | null = null;
  private hovered: string | null = null;
  /** When the mouse hovers over a restaurant on the map, the event view should also expand. */
  private pointed: string | null = null;
  /** Restaurants not yet loaded; move them once available. */
  private waiting: string | null = null;
  /** Expanding or collapsing a restaurant */
  private fans: Fans;
  /** Old icons hidden; replaced with larger ones for stores */
  private lifted = new Set<string>();
  /** Expanded map of areas that have been inspected */
  private frames = new Set<string>();
  private mouse = matchMedia('(hover: hover)').matches;
  private glow: Glow;
  /** When map stabilizes, show the restaurant and aggregated circles visible. Empty = moving, don't draw
   * red light yet. */
  private still: Shape[] = [];
  /** The content of the mini-cards is rendered here by React. */
  readonly card = document.createElement('div');
  private popup = new Popup({ closeButton: false, closeOnClick: false, focusAfterOpen: false, offset: 24, className: 'pin-card', maxWidth: 'none' }).setDOMContent(this.card);
  private carded: string | null = null;
  /** Cards on mobile should be tappable and fully visible. */
  private pinned = false;
  private resized = new ResizeObserver(() => this.placeCard());
  private zips = NO_ZIPS;
  private picked: string[] = [];
  private near: Near | null = null;
  private spot: Spot;
  /** Pinning maps: place pin in center, map loads there */
  private placing = false;
  /** Clicking a ZIP code on the map doesn't open the restaurant details. */
  private picking = false;
  private creditTimer = 0;
  private theme: Theme;
  private look: Look;
  private on: Handlers;
  private padding: Padding;
  private phone = false;
  private motion = !matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(container: HTMLElement, theme: Theme, look: Look, padding: Padding, on: Handlers) {
    this.theme = theme;
    this.look = look;
    this.on = on;
    this.padding = padding;
    const map = new MapLibre({
      container, style: blankStyle(theme), bounds: region.view, fitBoundsOptions: { padding },
      minZoom: 7, maxZoom: 18, attributionControl: false, dragRotate: false, pitchWithRotate: false, fadeDuration: 120, locale: mapText(),
    });
    this.map = map;
    this.fans = new Fans(this.motion, (key) => !!this.spots.get(key)?.place.event, () => this.drawFocus());
    this.glow = new Glow(map);
    this.spot = new Spot(map, () => {
      // The right column has map buttons; pinning them below is hard to click.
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
    // Browser only provides location for https or local addresses; when on mobile over local http, the
    // button doesn't work, so we don't include it.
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
      const { key, cluster, stack } = this.at(e.point);
      this.on.stack(stack ?? null);
      if (cluster || stack) return;
      // Collapse the mini-cards, keep the icons visible, mouse stays on the icon
      if (key) this.on.hover(null);
      this.on.select(key);
    });
    // Icons stack on top of each other, so we only recognize the one on top each time.
    map.on('mousemove', (e) => {
      const { key, cluster, stack } = this.at(e.point);
      this.hover(key, cluster || !!stack);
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

  setPhone(phone: boolean) {
    if (phone === this.phone) return;
    this.phone = phone;
    if (region.rated) this.source('places')?.setClusterOptions({ cluster: true, clusterMaxZoom: GROUP_UNTIL, clusterRadius: groupRadius(phone) });
  }

  /** Clicking a restaurant icon on the map doesn't open the restaurant details. */
  private get busy() {
    return this.picking || this.placing;
  }

  /** MapLibre reads text only once, when the button is created. Language changes must be handled manually. */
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
    // Base map shows for 5 seconds on first load, then collapses to just ⓘ. This follows the OpenStreetMap
    // attribution guidelines.
    if (style.glyphs && !creditSeen()) this.map.once('idle', () => {
      this.creditTimer = window.setTimeout(() => {
        this.foldCredit();
        try { localStorage.setItem(CREDIT_SEEN, '1'); } catch { /* Can't save, so shows 5 seconds each time */ }
      }, 5000);
    });
  }

  /** Mark as collapsed; MapLibre won't auto-expand afterward. Click ⓘ to expand. */
  private foldCredit() {
    const box = this.map.getContainer().querySelector('.maplibregl-ctrl-attrib');
    box?.classList.add('maplibregl-compact');
    box?.classList.remove('maplibregl-compact-show');
    box?.removeAttribute('open');
  }

  setPlaces(places: Place[]) {
    // When entering continuously, the same restaurant may be matched. If order and content don't change,
    // skip re-aggregating the map.
    if (this.places.length === places.length && places.every((p, i) => p === this.places[i])) return;
    this.places = places;
    this.unsettle();
    const { single, groups } = region.rated ? stacks(places) : { single: spread(places), groups: [] };
    const points = [...single, ...groups.flatMap(({ places, lng, lat }) => places.map((place) => ({ place, lng, lat })))];
    this.stacked = new Map(groups.map((g) => [g.key, g]));
    this.spots = new Map(points.map((p) => [p.place.key, p]));
    this.data = {
      type: 'FeatureCollection',
      features: [
        ...single.map(({ place, lng, lat }) => {
          const ring = RING.indexOf(ringTone(place));
          return {
            type: 'Feature' as const,
            geometry: { type: 'Point' as const, coordinates: [lng, lat] },
            // Green circles count as pass in aggregates, but individual stores keep their original color and score.
            properties: { key: place.key, live: !!place.event?.live, n: 1, ...(ring >= 0 && { [COUNTS[ring]!]: 1 }), ...(place.alert && { warn: 1 }), icon: pinId(place), order: orderOf(place), ...(place.event && { name: place.name }) },
          };
        }),
        ...groups.map(({ key, places, lng, lat }) => {
          const counts = countsOf(places);
          const warn = places.some((p) => p.alert);
          return {
            type: 'Feature' as const,
            geometry: { type: 'Point' as const, coordinates: [lng, lat] },
            properties: { key, live: false, n: places.length, ...Object.fromEntries(counts.map((n, i) => [COUNTS[i], n])), warn: warn ? 1 : 0, icon: clusterId(counts, places.length, warn), order: 4 },
          };
        }),
      ],
    };
    this.source('places')?.setData(this.data);
    this.keepClear();
    if (this.source('places')) this.map.removeFeatureState({ source: 'places' });
    this.lifted.clear();
    this.focus();
    this.placeCard();
    if (this.waiting && this.spots.has(this.waiting)) this.show(this.waiting);
  }

  /** Keep zoomed-in restaurant labels clear of other icons. Preserve basemap labels at lower zoom levels. */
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

  /** A non-null placing value sets the radius in miles while positioning a pin. */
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

  /** The visible areas: left, top, right, bottom */
  private room(): [number, number, number, number] {
    const { clientWidth: w, clientHeight: h } = this.map.getContainer();
    const { top, bottom, left, right } = this.padding;
    return [left, top, Math.max(left, w - right), Math.max(top, h - bottom)];
  }

  /** The pin is right in front of us, the right size—don't move the map, or the view will jump when we let go. */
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
    // Once visible, don't move the map
    if (visible && zoom >= 12.5) return;
    this.map.easeTo({ center: [p.lng, p.lat], zoom: Math.max(zoom, 14), offset: [(pad.left - pad.right) / 2, (pad.top - pad.bottom) / 2], duration: this.motion ? 550 : 0 });
  }

  fit() {
    if (this.pinInView()) return;
    const b = new LngLatBounds();
    // Selected ZIP code shows entire boundary, all stores within
    for (const code of this.picked) {
      const box = this.zips.get(code)?.box;
      if (box) b.extend(box);
    }
    if (this.near) for (const c of ring(this.near)) b.extend(c);
    if (b.isEmpty()) for (const p of this.spots.values()) b.extend([p.lng, p.lat]);
    if (b.isEmpty()) return;
    // When the window is narrow, panels may touch with no gap.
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
      type: 'geojson', data: this.data, promoteId: 'key', cluster: true, clusterRadius: groupRadius(this.phone), clusterMaxZoom: GROUP_UNTIL,
      clusterProperties: { n: total('n'), warn: ['max', ['coalesce', ['get', 'warn'], 0]], ...Object.fromEntries(COUNTS.map((c) => [c, total(c)])) },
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
        'icon-image': CLUSTER_ICON,
        'icon-allow-overlap': true, 'icon-ignore-placement': true,
      },
    });
    map.addLayer({
      id: 'glow', type: 'circle', source: 'places', filter: ['all', ['!', ['has', 'point_count']], ['get', 'live']],
      // Static base layer. The glowing layer is drawn by glow.ts when breathing.
      paint: { 'circle-color': `rgb(${GLOW[this.theme]})`, 'circle-blur': 0.75, 'circle-radius': this.motion ? 26 : 29, 'circle-opacity': this.motion ? 0.45 : 0.65 },
    });
    map.addLayer({
      id: 'pins', type: 'symbol', source: 'places', filter: ['!', ['has', 'point_count']],
      layout: { 'icon-image': ['get', 'icon'], 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-padding': 0, 'symbol-sort-key': ['get', 'order'] },
    });
    this.keepClear();
    map.addLayer({
      id: 'focus-ring', type: 'circle', source: 'focus',
      filter: ['!', ['get', 'cards']], // Card expansion is already clear—no need for gray circles padding
      paint: { 'circle-radius': 24, 'circle-color': this.theme === 'dark' ? '#fff' : '#14191e', 'circle-opacity': 0.16 },
    });
    map.addLayer({
      id: 'focus', type: 'symbol', source: 'focus',
      layout: { 'icon-image': ['get', 'icon'], 'icon-size': ['get', 'size'], 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'symbol-sort-key': ['get', 'open'] },
    });
    // When the base map hasn't loaded, there's no font, so don't display postal codes.
    if (map.getStyle().glyphs) {
      map.addLayer({
        id: 'zip-names', type: 'symbol', source: 'zip-names',
        layout: { 'text-field': ['get', 'zip'], 'text-font': ZIP_TEXT, 'text-size': 13, 'symbol-sort-key': ['case', ['get', 'on'], 0, 1] },
        paint: { 'text-color': ink, 'text-halo-color': this.theme === 'dark' ? '#1c2126' : '#fff', 'text-halo-width': 1.5 },
      }, 'clusters');
    }
    // Event view: After zooming, the restaurant name appears below the icon; violation type is visible in
    // the icon. If space is tight, no text is shown—icons only.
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

  /** Draw only selected by default; draw all when point-selected */
  private drawZips() {
    const on = new Set(this.picked);
    const shown = [...this.zips].filter(([code]) => this.picking || on.has(code));
    this.source('zips')?.setData({ type: 'FeatureCollection', features: shown.map(([code, z]) => ({ ...z.feature, properties: { zip: code, on: on.has(code) } })) });
    this.source('zip-names')?.setData({ ...EMPTY, features: shown.map(([code, { feature: f }]) => ({
      type: 'Feature', geometry: { type: 'Point', coordinates: [f.properties.x, f.properties.y] }, properties: { zip: code, on: on.has(code) },
    })) });
    // When a restaurant is clicked, its icon fades so the street number is not obscured.
    const shade = this.picking ? 0.3 : 1;
    if (this.map.getLayer('clusters')) this.map.setPaintProperty('clusters', 'icon-opacity', shade);
    if (this.map.getLayer('pins')) this.map.setPaintProperty('pins', 'icon-opacity', ['case', ['boolean', ['feature-state', 'lifted'], false], 0, shade]);
    if (this.map.getLayer('glow')) this.map.setLayoutProperty('glow', 'visibility', this.picking ? 'none' : 'visible');
    this.cursor(false);
  }

  private cursor(over: boolean) {
    this.map.getCanvas().style.cursor = over || this.busy ? 'pointer' : '';
  }

  /** Highlight selected and hovered restaurant pins with larger size. Use a short animation to expand and
   * collapse the card in event view. */
  private focus() {
    const now = new Map<string, number>();
    // Expand only partially for selected items; fully expand when mouse hovers. On mouse-less devices,
    // expand fully by default.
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
    // Collapse expanded views and discard them once collected; visiting many stores doesn't consume memory.
    if (!this.fans.open.size) {
      for (const icon of this.frames) if (this.map.hasImage(icon)) this.map.removeImage(icon);
      this.frames.clear();
    }
    // When enlarging, hide the original one, otherwise gaps in the expanded cards will show unexpanded content.
    const up = new Set([...this.fans.open].filter(([key, open]) => open > 0.2 && this.spots.get(key)?.place.event).map(([key]) => key));
    for (const key of new Set([...up, ...this.lifted])) if (up.has(key) !== this.lifted.has(key)) this.map.setFeatureState({ source: 'places', id: key }, { lifted: up.has(key) });
    this.lifted = up;
    this.drawGlow();
  }

  /** Map is stable: note current icons, highlight pulsing red lights */
  private settle() {
    const layers = ['pins', 'clusters'].filter((l) => this.map.getLayer(l));
    // No need to look for other icons if no restaurant has red light violations.
    const any = this.motion && !this.picking && !!this.map.getLayer('glow') && this.map.queryRenderedFeatures({ layers: ['glow'] }).length > 0;
    this.still = !any ? [] : this.map.queryRenderedFeatures({ layers }).map((f) => {
      const { key, icon, ...of } = f.properties as Record<string, string>;
      const spot = key ? this.spots.get(key) : undefined;
      const { x, y } = this.map.project(spot ?? ((f.geometry as Point).coordinates as [number, number]));
      return { key, x, y, size: 1, icon: icon ?? clusterId(COUNTS.map((c) => Number(of[c])), Number(of.n), Number(of.warn) > 0 && this.map.getZoom() >= DOTS_FROM) };
    });
    this.drawGlow();
  }

  private unsettle() {
    this.still = [];
    this.glow.hide();
  }

  private drawGlow() {
    const lit = this.still.filter((s) => s.key && this.spots.get(s.key)?.place.event?.live);
    // The restaurant shown in expanded view
    this.glow.draw(lit, this.still.map((s) => {
      const open = s.key ? this.fans.open.get(s.key) : undefined;
      const place = s.key ? this.spots.get(s.key)?.place : undefined;
      return open && place?.event ? { ...s, icon: pinId(place, frameOf(open)), size: grown(open) } : s;
    }));
  }

  /** Which restaurant is at the top, or the regional circle? */
  private at(point: MapPoint): { key: string | null; cluster: boolean; stack?: string } {
    const layers = ['focus', 'pins', 'clusters'].filter((l) => this.map.getLayer(l));
    for (const f of this.busy ? [] : this.map.queryRenderedFeatures(point, { layers })) {
      if (f.layer.id === 'clusters') return { key: null, cluster: true };
      const key = f.properties.key as string;
      if (this.stacked.has(key)) return { key: null, cluster: false, stack: key };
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

  /** After reading content, card height increases; need to reposition. */
  private placeCard() {
    const shop = this.carded ? this.spots.get(this.carded) : undefined;
    const p = shop ?? (this.carded ? this.stacked.get(this.carded) : undefined);
    if (!p) return void this.popup.remove();
    this.popup.setLngLat([p.lng, p.lat]);
    this.popup.setOffset(!shop ? 30 : shop.place.event ? CLEAR : 24);
    if (!this.popup.isOpen()) this.popup.addTo(this.map);
    if (!this.pinned) return;
    // When the card is obscured by the search bar, drawer, or right-side button, pan the map slightly.
    const outer = this.map.getContainer().getBoundingClientRect();
    const c = this.card.getBoundingClientRect();
    if (!c.height) return;
    const { top, bottom, left, right } = this.padding;
    // A list of shops also opens on wide screens, where the panels cover the sides.
    const [west, east] = shop ? [12, 60] : [Math.max(12, left - 20), Math.max(60, right)];
    const x = Math.min(0, c.left - outer.left - west) || Math.max(0, c.right - outer.right + east);
    const y = Math.min(0, c.top - outer.top - top + 20) || Math.max(0, c.bottom - outer.bottom + bottom);
    if (x || y) this.map.panBy([x, y], { duration: this.motion ? 300 : 0 });
  }

  private async expand(e: MapLayerMouseEvent) {
    const f = e.features?.[0];
    if (!f || this.busy) return;
    const zoom = await this.source('places')!.getClusterExpansionZoom(f.properties.cluster_id as number);
    // Keep the group in the part the panels leave free. Bay still centres on the whole screen, where a phone's sheet hides it.
    const { top, bottom, left, right } = this.padding;
    const offset: [number, number] = region.rated ? [(left - right) / 2, (top - bottom) / 2] : [0, 0];
    this.map.easeTo({ center: (f.geometry as Point).coordinates as [number, number], zoom: Math.max(zoom, this.map.getZoom() + 1), offset, duration: this.motion ? 450 : 0 });
  }

  private reportBounds() {
    // Only count the part not obscured by the panel
    const { clientWidth: w, clientHeight: h } = this.map.getContainer();
    const a = this.map.unproject([this.padding.left, h - this.padding.bottom]);
    const b = this.map.unproject([w - this.padding.right, this.padding.top]);
    this.on.bounds([a.lng, a.lat, b.lng, b.lat]);
  }
}
