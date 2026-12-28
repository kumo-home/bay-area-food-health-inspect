import * as region from '#region';
import { IconCheck, IconLayoutSidebarLeftCollapse, IconLayoutSidebarLeftExpand, IconRefresh, IconSearch, IconX } from '@tabler/icons-react';
import clsx from 'clsx';
import { Component, lazy, type ReactNode, startTransition, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { toast, Toaster } from 'sonner';
import { AllTimeNote, CountyChips, countyStatus, Coverage, DataNotes } from './components/Counties';
import { Detail } from './components/Detail';
import { GroupDetail } from './components/GroupDetail';
import { FilterSheet } from './components/FilterSheet';
import { Filters } from './components/Filters';
import { Matcher } from './components/Matcher';
import { Mine, type MinePage } from './components/Mine';
import { EventFilter } from './components/EventFilter';
import { DETAIL, fitWidth, LIST, needsSinglePanel, Panel, type Size } from './components/Panel';
import { PlaceList } from './components/PlaceList';
import { type Official, SearchBar } from './components/SearchBar';
import { PinBar } from './components/PinBar';
import { PickBar } from './components/PickBar';
import { type Angle, Settings } from './components/Settings';
import { SignFilter } from './components/SignFilter';
import { SortMenu } from './components/SortMenu';
import { TypeFilter } from './components/TypeFilter';
import { Sheet, type Snap, snapHeight } from './components/Sheet';
import { Segmented } from './components/Segmented';
import { Button, Count, IconButton, Switch } from './components/ui';
import { API_VERSION, getHealth, getMeta, HOSTED, lastHealth } from './lib/api';
import { type Entry, loadDirectory, type Loaded, type Point } from './lib/directory';
import { eventCounts, eventNames } from './lib/events';
import { remember } from './lib/find';
import { emptyGroup, groupFor, groupPlaces, isGroupKey, membersOf, withGroups } from './lib/groups';
import { ownKey, useLang, useMedia, useMine, useRecent, useStored, useWindowSize } from './lib/hooks';
import { count, t } from './lib/lang';
import { byDistance, filterNear, type Near, nearName, type Origin } from './lib/near';
import { findOffices, shopsIn } from './lib/offices';
import { byScore, filterEvents, type Later, linkedPlace, mergeHistory, openingHealth, ratedItems, ratedPlaces, recentPlaces, type ScoreOrder, shownTypes, visitedPlaces, withPoint } from './lib/places';
import { filterSigns, signCounts, signName } from './lib/ratings';
import { countyCounts, DEFAULT_DAYS, forCounty, inBounds, matchPlaces } from './lib/results';
import { filterTypes, shopTypeCounts, shopTypeName, typeIn } from './lib/shop-types';
import type { County, EventType, Health, Meta, Place, RecentState, Shop, ShopType, Sign } from './lib/types';
import { readUrl, useUrl } from './lib/url';
import { useMatch } from './lib/use-match';
import { filterByZip, loadZips, type Zips, zipText } from './lib/zips';
import type { Bounds } from './map/engine';
import { fetchStyle, type Look, type Theme } from './map/style';

const MapCanvas = lazy(() => import('./components/MapCanvas'));
const NONE: County[] = [];
const NOTHING: Place[] = [];
const NO_SHOPS: Shop[] = [];
const NO_ENTRIES: Entry[] = [];
const NO_ZIPS: string[] = [];
type View = 'recent' | 'mine';

/** Map fails in browsers without WebGL; list and details still work. */
class MapBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed ? <p className="absolute top-1/2 right-0 left-0 px-6 text-center text-muted md:left-[420px]">{t('地图打不开，可能是浏览器关掉了 WebGL。列表和检查记录仍然能用。', 'The map cannot open. WebGL may be turned off in your browser. The list and inspections still work.')}</p> : this.props.children;
  }
}

export function App() {
  const { lang, chosen: chosenLang, choose: chooseLang } = useLang();
  const [meta, setMeta] = useState<Meta | null>(null);
  const [view, setView] = useState<View>('recent');
  const isPublic = view !== 'mine';
  /** In settings: show score as icon, or show violations. Which restaurants? */
  const [angle, setAngle] = useStored<Angle>('angle', 'score');
  const isEvents = angle === 'event';
  const [days, setDays] = useStored<string>(ownKey('days'), DEFAULT_DAYS);
  const [closureOnly, setClosureOnly] = useStored(ownKey('closureOnly'), false);
  const [hidePassed] = useStored('hidePassed', false); // Old toggle, only for carrying forward previous selections
  const [later, setLater] = useStored<Later>(ownKey('later'), hidePassed && !region.rated ? 'open' : 'all');
  const [eventTypes, setEventTypes] = useState<EventType[]>([]);
  /** Rated regions, score view: which ratings, and only shops with a warning */
  const [signs, setSigns] = useState<Sign[]>([]);
  const [alerts, setAlerts] = useState(false);
  /** Rated regions, both views: which sorts of place */
  const [shopTypes, setShopTypes] = useState<ShopType[]>([]);
  const [raw, setRaw] = useStored(ownKey('rawPoints'), false);
  const [problemsOnly, setProblemsOnly] = useState(false);
  const [minePage, setMinePage] = useState<MinePage | null>(null);
  const [pickedCounty, setCounty] = useState<string | null>(() => readUrl().county);
  const [query, setQuery] = useState('');
  const [inMap, setInMap] = useState(false);
  const [bounds, setBounds] = useState<Bounds | null>(null);
  const [selected, setSelected] = useState<string | null>(() => readUrl().shop);
  const openingLink = useRef(selected);
  /** Open a restaurant from a search or share link—it might not be on the list. Close the details and it
   * removes from the map. */
  const [link, setLink] = useState<{ id: string; health: Health | null } | 'loading' | null>(selected ? 'loading' : null);
  const [directory, setDirectory] = useState<{ entries: Entry[]; state: Loaded }>({ entries: [], state: 'loading' });
  const [searched, setSearched] = useStored<Shop[]>(ownKey('searched'), NO_SHOPS);
  const [hovered, setHovered] = useState<string | null>(null);
  /** Tap the restaurant icon on mobile map: first show a mini card, then detail on tap */
  const [carded, setCarded] = useState<string | null>(null);
  const [zips, setZips] = useState<Zips | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [picking, setPicking] = useState(false);
  /** Placing pins on the map, not finalized yet */
  const [placing, setPlacing] = useState(false);
  const [fitKey, setFitKey] = useState(0);
  const [folded, setFolded] = useState(false);
  const [barFirst, setBarFirst] = useStored('barFirst', false);
  const [barOn, setBar] = useState(barFirst);
  /** Tell new visitors what the magnifying glass reveals. Show it once, then hide it. */
  const [tipSeen, setTipSeen] = useStored('searchTip', barFirst);
  const [tipOpen, setTipOpen] = useState(!tipSeen && !selected);
  const [estimates, setEstimates] = useStored('estimates', true);
  /** Find nearby restaurants from this location. Use either ZIP code, map bounds, or one at a time. */
  const [around, setAround] = useState<Near | null>(null);
  /** The location button shows the restaurant nearest to the clicked point. It's only for sorting, not
   * filtering. */
  const [located, setLocated] = useState<{ lat: number; lng: number } | null>(null);
  const [lastShop, setLastShop] = useState<Origin | null>(null);
  /** No sort selected: order by distance (nearest first), otherwise by inspection date. After selecting a
   * store, clicking another starts from the previously selected one. */
  const [sort, setSort] = useState<'default' | ScoreOrder | Origin | null>(null);
  const [miles, setMiles] = useStored('miles', '1');
  const [snap, setSnap] = useState<Snap>('half');
  const [chosen, setChosen] = useStored<Theme | null>('theme', null);
  const [look, setLook] = useStored<Look>('look', 'plain');
  const systemDark = useMedia('(prefers-color-scheme: dark)');
  const phone = useMedia('(max-width: 767px)');
  const theme: Theme = chosen ?? (systemDark ? 'dark' : 'light');
  const search = useRef<HTMLInputElement>(null);
  const detailBox = useRef<HTMLDivElement>(null);
  const [listSize, setListSize] = useStored<Size>('listSize', { w: LIST.w, h: null });
  const [detailSize, setDetailSize] = useStored<Size>('detailSize', { w: DETAIL.w, h: null });
  useWindowSize();
  /** Minimize the left sidebar, leaving only a small button. */
  const [listShut, setListShut] = useStored('listShut', false);
  const listWidth = fitWidth(listSize.w, LIST);
  /** The left sidebar (or its compact button) takes up width; the search bar above should expand to fill
   * the remaining space. */
  const listRoom = listShut ? 116 : listWidth + 12;
  const detailWidth = fitWidth(detailSize.w, DETAIL);

  const loadMeta = useCallback(() => {
    getMeta().then(setMeta, (e: Error) => toast.error(e.message, { duration: Infinity, action: { label: t('重试', 'Retry'), onClick: loadMeta } }));
  }, []);
  useEffect(loadMeta, [loadMeta]);
  useEffect(() => {
    const id = openingLink.current;
    if (id && isGroupKey(id)) setLink({ id, health: null });
    else if (id) getHealth(id, true).then((health) => setLink({ id, health }), () => setLink({ id, health: null }));
  }, []);
  useEffect(() => {
    document.documentElement.lang = lang === 'zh' ? 'zh-Hans' : 'en';
    document.title = region.title();
  }, [lang]);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    fetchStyle(theme, look).catch(() => {});
  }, [theme, look]);

  // File not uploaded on time; don't let browser load that file
  useEffect(() => {
    const stop = (e: DragEvent) => e.preventDefault();
    addEventListener('dragover', stop);
    addEventListener('drop', stop);
    return () => {
      removeEventListener('dragover', stop);
      removeEventListener('drop', stop);
    };
  }, []);

  const counties = meta?.counties ?? NONE;
  // County names in the URL might be incorrect.
  const county = !meta || counties.some((c) => c.id === pickedCounty && c.recent) ? pickedCounty : null;
  const latest = useRecent(counties);
  // A rated region's list already goes back a year.
  const needsHistory = days === 'all' && !region.rated;
  const history = useRecent(needsHistory ? counties : NONE, true);
  const { state: recent, retry } = needsHistory ? history : latest;
  /** Rated regions show every shop in score view, so time does not matter there. */
  const everyShop = region.rated && !isEvents;
  const mine = useMine();
  const listing = isPublic || !minePage && !!mine.imported && (mine.imported.places.length > 0 || !mine.imported.unresolved);
  // Fetch restaurant names only when search bar is opened; subsequent typing is browser-local comparison.
  const canFind = !!meta?.find && isPublic;
  // Confirm visited restaurants using this list: display nearby stores in browser
  const needsNames = !isPublic && mine.stays.current.length > 0;
  const [listTry, setListTry] = useState(0);
  useEffect(() => {
    if ((canFind && barOn || needsNames) && meta?.directory) return loadDirectory(meta.directory, !meta.demo, (entries, state) => setDirectory({ entries, state }));
  }, [canFind, barOn, needsNames, meta, listTry]);
  const match = useMatch(mine, needsNames ? directory.entries : NO_ENTRIES, directory.state !== 'loading');
  const matching = !isPublic && !!match.round;
  const showSearch = barOn && listing && !matching;
  const window = days === 'all' ? null : Number(days);

  /** Rated regions: which permits belong to one supermarket, office or stadium */
  const index = useMemo(() => new Map(counties.flatMap((c) => { const s = latest.state[c.id]; return s?.phase === 'ready' ? [...membersOf(s.data)] : []; })), [counties, latest.state]);

  // Stores to display. A place with several permits stays apart until all filters are through, see `whole`.
  const matched = useMemo(() => {
    if (view === 'mine') return visitedPlaces(mine.imported?.places ?? [], mine.results, problemsOnly, estimates, undefined, isEvents, raw);
    const ready = (s: RecentState | undefined) => (s?.phase === 'ready' ? s.data : null);
    const rows = (c: County) => ready(latest.state[c.id])?.shops ?? [];
    if (everyShop) return withGroups(counties.flatMap((c) => ratedPlaces(c.id, rows(c), raw)), index);
    const items = region.rated ? counties.flatMap((c) => ratedItems(c.id, rows(c))) : counties.flatMap((c) => (window === null ? mergeHistory(ready(latest.state[c.id]), ready(history.state[c.id])) : ready(latest.state[c.id])?.items ?? []));
    return withGroups(recentPlaces(items, { days: window, closureOnly, later, events: isEvents }), index);
  }, [view, mine.imported, mine.results, problemsOnly, estimates, counties, latest.state, history.state, window, closureOnly, later, isEvents, everyShop, raw, index, lang]);
  const nearby = useMemo(() => (around ? filterNear(matched, around) : zips && picked.length ? filterByZip(matched, picked, zips) : matched), [matched, picked, zips, around, lang]);
  /** Permits registered in the one office building that the search text means */
  const inOffice = useMemo(() => {
    const { code, loose, list } = findOffices(region.offices, isPublic ? query : '');
    if (list.length !== 1) return null;
    // Without ratings the list holds recent problems only. The search bar adds the other registrations.
    const all = counties.flatMap((c) => { const s = latest.state[c.id]; return s?.phase !== 'ready' ? [] : !region.rated ? s.data.items.map((i): Shop => ({ id: i.id, county: c.id, name: i.name, address: i.address ?? '', city: i.city ?? '', zip: i.postal_code ?? '', lat: i.lat, lng: i.lng, last: i.events[0]?.date ?? '' })) : (s.data.shops ?? []).map(([id, name, address, city, zip, lat, lng, , , , last]): Shop => ({ id: `${c.id}:${id}`, county: c.id, name, address, city, zip, lat, lng, last: last ?? '' })); });
    if (!all.length) return null;
    const shops = shopsIn(list[0]!, all);
    return { code, loose, shops, ids: new Set(shops.flatMap((s) => index.get(s.id)?.group.ids ?? s.id)) };
  }, [isPublic, query, counties, latest.state, index]);
  const { places: found, near, filterText } = useMemo(() => {
    const plain = matchPlaces(nearby, query);
    // A nickname such as Otter is also a word in restaurant names: those come first, if there are any.
    return inOffice && (inOffice.code || (plain.near && inOffice.loose !== 'typo') || !plain.places.length) ? matchPlaces(nearby, query, inOffice.ids) : plain;
  }, [nearby, query, inOffice]);
  const byType = isEvents && isPublic;
  const byShopType = region.rated && isPublic;
  const ofType = useMemo(() => (byShopType ? filterTypes(found, shopTypes) : found), [byShopType, found, shopTypes]);
  const narrow = useCallback((list: Place[]) => (byType ? filterEvents(list, shownTypes(eventTypes), undefined, closureOnly && !eventTypes.length) : everyShop && isPublic ? filterSigns(list, signs, alerts) : list), [byType, everyShop, isPublic, eventTypes, closureOnly, signs, alerts]);
  /** In score view one matching department brings in the whole place; events show only what was found. */
  const whole = useCallback((list: Place[]) => (isPublic ? groupPlaces(list, everyShop ? matched : undefined) : list), [isPublic, everyShop, matched]);
  const hits = useMemo(() => whole(narrow(ofType)), [whole, narrow, ofType]);
  const activeCounty = isPublic ? county : null;
  const onMap = useMemo(() => forCounty(hits, activeCounty), [hits, activeCounty]);
  const visible = useMemo(() => inBounds(hits, inMap ? bounds : null), [hits, inMap, bounds]);
  const counts = useMemo(() => countyCounts(visible), [visible]);
  /** Number per category: same range as the list, but not filtered by type. */
  const typeCounts = useMemo(() => (byType ? eventCounts(forCounty(inBounds(whole(ofType), inMap ? bounds : null), activeCounty)) : []), [byType, whole, ofType, inMap, bounds, activeCounty]);
  const signCount = useMemo(() => (everyShop && isPublic ? signCounts(inBounds(whole(filterSigns(ofType, [], alerts)), inMap ? bounds : null)) : null), [everyShop, isPublic, whole, ofType, alerts, inMap, bounds]);
  /** Shops of each type among those the other filters leave */
  const shopTypeCount = useMemo(() => (byShopType ? shopTypeCounts(inBounds(whole(narrow(found)), inMap ? bounds : null)) : null), [byShopType, whole, narrow, found, inMap, bounds]);
  const aroundOrigin = useMemo<Origin | null>(() => around && { id: 'around', lat: around.lat, lng: around.lng, label: nearName(around).split(',')[0]! }, [around, lang]);
  const anchor = typeof sort === 'object' ? sort : null;
  // Event view shows no scores, so the order there falls back as if none was picked.
  const scoreOrder = !isEvents && (sort === 'high' || sort === 'low') ? sort : null;
  const origin = sort === 'default' || scoreOrder ? null : anchor ?? aroundOrigin;
  const listed = useMemo(() => {
    const rows = visible === hits ? onMap : forCounty(visible, activeCounty);
    return scoreOrder ? byScore(rows, scoreOrder) : origin ? byDistance(rows, origin) : rows;
  }, [visible, hits, onMap, activeCounty, origin, scoreOrder]);
  const scored = useMemo(() => listed.filter((p) => p.score != null).length, [listed]);
  const passed = useMemo(() => listed.filter((p) => p.passedOn).length, [listed]);
  // Changing the search, county, time or type filters never closes open details: a shop that no longer
  // matches leaves the list but keeps its icon and details until the user closes it. Shops from shared
  // links and search work the same way.
  /** The rows of these permits, as in score view whatever the current view is */
  const permits = useCallback((ids: string[]) => {
    const wanted = new Set(ids);
    return withGroups(counties.flatMap((c) => { const s = latest.state[c.id]; return s?.phase === 'ready' ? ratedPlaces(c.id, (s.data.shops ?? []).filter((r) => wanted.has(`${c.id}:${r[0]}`)), raw) : []; }), index);
  }, [counties, latest.state, index, raw, lang]);
  const inside = useMemo(() => inOffice && !region.rated ? recentPlaces(counties.flatMap((c) => { const s = latest.state[c.id]; return s?.phase === 'ready' ? s.data.items.filter((i) => inOffice.ids.has(i.id)) : []; }), { days: null, closureOnly: false, later: 'all' })
    : inOffice && groupPlaces(permits([...inOffice.ids])).sort((a, b) => Number(b.type === 'canteen') - Number(a.type === 'canteen')), [inOffice, permits, counties, latest.state]);
  /** The place that is open, or that holds the open permit. Links and search lead to single permits. */
  const group = isPublic && selected ? groupFor(index, selected) : undefined;
  const linked = useMemo(() => {
    if (group) {
      if (onMap.some((p) => p.key === group.key)) return null;
      const members = matched.filter((p) => p.group === group);
      return members.length ? groupPlaces(members)[0]! : emptyGroup(group, permits(group.ids.slice(0, 1))[0]!);
    }
    if (!isPublic || link === 'loading') return null;
    const shown = link ?? (selected ? { id: selected, health: lastHealth(selected) } : null);
    return shown?.health ? linkedPlace(shown.id, shown.health, undefined, isEvents, raw) : null;
  }, [isPublic, link, selected, group, matched, permits, onMap, isEvents, raw, lang]);
  const pins = useMemo(() => (linked && !onMap.some((p) => p.key === linked.key) ? [...onMap, linked] : onMap), [onMap, linked]);
  const current = useMemo(() => pins.find((p) => p.key === (group?.key ?? selected)) ?? null, [pins, group, selected]);
  /** One permit of the open place, and those that the event view has nothing to show for */
  const part = useMemo(() => (group && selected && !isGroupKey(selected) ? current?.members?.find((m) => m.key === selected) ?? permits([selected])[0] : undefined), [group, selected, current, permits]);
  const rest = useMemo(() => {
    const shown = new Set(current?.members?.map((m) => m.key));
    return group && !everyShop ? permits(group.ids.filter((id) => !shown.has(id))) : NOTHING;
  }, [group, current, everyShop, permits]);
  // On mobile, when detail panel is closed, remember the last restaurant tapped so users can sort the
  // list by it upon return.
  const chosenShop = current ?? pins.find((p) => p.key === carded);
  useEffect(() => {
    if (chosenShop?.lat != null && chosenShop.lng != null) setLastShop({ id: `shop:${chosenShop.key}`, lat: chosenShop.lat, lng: chosenShop.lng, label: chosenShop.name });
  }, [chosenShop?.key, chosenShop?.lat, chosenShop?.lng, chosenShop?.name]);
  const single = !phone && !!current && needsSinglePanel(innerWidth, listRoom, detailWidth);
  const leftRoom = single ? detailWidth + 12 : listRoom;
  const rightRoom = current && !single ? detailWidth + 12 : 0;
  const loading = isPublic && (!meta || counties.some((c) => c.recent && (
    (recent[c.id]?.phase ?? 'loading') === 'loading' ||
    (window === null && recent[c.id]?.phase === 'error' && (latest.state[c.id]?.phase ?? 'loading') === 'loading')
  )));

  /** No county gave a list: zero places would be wrong, so say that it failed. */
  const sources = counties.filter((c) => c.recent);
  const broken = isPublic && sources.length > 0 && sources.every((c) => { const s = recent[c.id]; return s?.phase === 'error' && !s.outdated; });
  const retryAll = () => sources.forEach((c) => retry(c.id));

  // Operations
  const linkedNow = useRef<{ id: string; health: Health | null } | null>(null);
  linkedNow.current = link === 'loading' ? null : link;
  const select = useCallback((key: string | null) => {
    openingLink.current = null;
    setSelected(key);
    setLink((l) => (l && l !== 'loading' && l.id !== key ? null : l));
    setHovered(null);
    setCarded(null);
    if (key) setSnap((s) => (s === 'peek' ? 'half' : s));
  }, []);
  /** Open a restaurant from search. Only show on map when details are open, not in the list. */
  const openFound = (s: Shop) => {
    select(s.id);
    setSearched(remember(searched, s));
    if (onMap.some((p) => p.key === s.id) || index.has(s.id)) return;
    const shown = lastHealth(s.id);
    setLink({ id: s.id, health: shown ? withPoint(shown, s) : openingHealth(s) });
    const update = (h: Health) => h.restaurant?.name && setLink((l) => (l && l !== 'loading' && l.id === s.id ? { id: s.id, health: withPoint(h, s) } : l));
    getHealth(s.id, true).then(update, () => {}); // Failures shown in details
  };
  /** Filters may leave it out of the list. */
  const openInside = (key: string) => {
    const shop = inOffice?.shops.find((s) => s.id === key);
    if (shop) openFound(shop);
    else select(key);
  };
  const tapPin = useCallback((key: string | null) => {
    select(null);
    // The restaurant's icon appears when selected from the search results: switch detail view to a mini
    // card, and keep the icon visible.
    if (key) setLink((l) => l ?? (linkedNow.current?.id === key ? linkedNow.current : null));
    setCarded(key);
    if (key) setSnap('peek'); // Draw the drawer down to make room for the cards
  }, [select]);
  useEffect(() => {
    if (carded && !pins.some((p) => p.key === carded)) setCarded(null);
    // Waitlist only applies when directly opening a link with 'shop'. Immediately clear URL after
    // filtering out previously shown shops.
    if (current) openingLink.current = null;
    if (!selected || current) return;
    if (openingLink.current === selected) {
      if (loading || link === 'loading') return;
      toast(t('没能打开链接里的店，请稍后再试。', 'Could not open the place in this link. Please try again later.'));
    }
    select(null);
  }, [selected, current, loading, link, carded, pins, select]);
  useUrl(isPublic, county, selected, select);
  const close = useCallback((byKey: boolean) => {
    const key = selected;
    const row = current?.key ?? key;
    const box = detailBox.current;
    const done = () => {
      // In the narrow window, revert the list first to capture keyboard focus.
      flushSync(() => { setSelected((now) => (now === key ? null : now)); setLink((l) => (l && l !== 'loading' && l.id === key ? null : l)); });
      requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-place="${CSS.escape(row ?? '')}"]`)?.focus({ preventScroll: true, focusVisible: byKey } as FocusOptions));
    };
    if (box && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const fade = box.animate([{}, { opacity: 0, transform: 'translateX(12px)' }], { duration: 120, easing: 'ease-in', fill: 'forwards' });
      // When fading out, if another restaurant is clicked, the panel stays open; need to reset the styles.
      fade.onfinish = () => { done(); requestAnimationFrame(() => fade.cancel()); };
    } else done();
  }, [selected, current]);
  const switchView = (v: View) => {
    setView(v);
    select(null);
    setPlacing(false);
    setMinePage(null);
    match.close();
    setQuery('');
    if (inMap) setFitKey((k) => k + 1); // Triggers updated when the following conditions change
  };
  const needZips = useCallback(() => {
    loadZips().then(setZips, () => toast.error(t('邮编边界没有加载出来，请检查网络后再试。', 'ZIP boundaries did not load. Check your connection and try again.')));
  }, []);
  /** Only visible on click. iPhone lets keyboard pop up only at click moment, so draw immediately then focus. */
  const showBar = useCallback(() => {
    flushSync(() => { setBar(true); setTipOpen(false); });
    search.current?.focus();
  }, []);
  /** Each location can only have one, replace old ones when selecting a new one. */
  const choosePlace = (next: { around?: Near | null; picked?: string[]; inMap?: boolean }) => {
    setAround(next.around ?? null);
    if (next.around) setSort(null); // Search location, nearest to farthest
    setPicked(next.picked ?? []);
    setInMap(!!next.inMap);
    if (next.picked?.length) needZips();
    // Address is more specific than county; if you don't remove it, selecting the wrong county shows zero
    // restaurants.
    if (next.around || next.picked?.length) setCounty(null);
  };
  const changeMiles = (v: string) => {
    setMiles(v);
    setAround((n) => n && { ...n, miles: Number(v) });
  };
  const foldList = (shut: boolean, byKey: boolean) => {
    setListShut(shut);
    // The clicked button is hidden; focus shifts to another.
    requestAnimationFrame(() => document.getElementById(shut ? 'list-open' : 'list-shut')?.focus({ preventScroll: true, focusVisible: byKey } as FocusOptions));
  };
  const startPicking = () => {
    needZips();
    select(null);
    setFolded(false);
    setSnap('peek');
    setPicking(true);
  };
  const stopPicking = useCallback(() => {
    setPicking(false);
    setSnap('half');
  }, []);
  const startPlacing = () => {
    select(null);
    setFolded(false);
    setSnap('peek');
    setPlacing(true);
  };
  const stopPlacing = useCallback(() => {
    setPlacing(false);
    setSnap('half');
  }, []);
  /** Pin placed. Move existing pins only, keep user's chosen sort order. */
  const dropPin = (at: { lat: number; lng: number }) => {
    const next: Near = { ...at, label: '', miles: around?.miles ?? Number(miles), me: false, pin: true };
    if (placing) stopPlacing();
    if (!around) return choosePlace({ around: next });
    setAround(next);
    setCounty(null);
  };
  const addZips = (codes: string[]) => {
    setPicked((old) => [...new Set([...old, ...codes])]);
    setFitKey((k) => k + 1);
  };
  const toggleZip = (code: string) => setPicked((old) => (old.includes(code) ? old.filter((z) => z !== code) : [...old, code]));
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      const typing = (e.target as HTMLElement).matches('input, textarea');
      if (e.key === '/' && !typing && !picking && !placing && !matching && listing) {
        e.preventDefault();
        showBar();
      } else if (e.key === 'Escape' && picking) stopPicking();
      else if (e.key === 'Escape' && placing) stopPlacing();
      else if (e.key === 'Escape' && matching) match.close();
      else if (e.key === 'Escape' && minePage) setMinePage(null);
      else if (e.key === 'Escape' && selected) close(true);
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [close, selected, picking, stopPicking, placing, stopPlacing, showBar, listing, matching, match.close, minePage]);

  const padding = useMemo(() => (phone
    ? { top: picking ? 130 : showSearch ? 76 : 40, right: 30, left: 30, bottom: Math.min(snapHeight(snap), snapHeight('half')) + 20 }
    : { top: picking ? 130 : showSearch ? 88 : 50, bottom: 60, left: listShut && !single ? 60 : leftRoom + 38, right: rightRoom + 60 }), [phone, snap, single, listShut, leftRoom, rightRoom, showSearch, picking]);

  // Panel
  const countyName = county && counties.find((c) => c.id === county)?.name.replace(/ County$/, '');
  /** Restaurants with recent yellow/red placards */
  const lookedUp = isPublic ? [] : (mine.imported?.places ?? []).flatMap((p) => { const h = mine.results.get(p.key); return h?.status === 'ok' ? [h] : []; });
  const hadIssue = lookedUp.filter((h) => h.problems).length;
  const when = [phone && isPublic && countyName, byShopType && shopTypes.length > 0 && shopTypes.map(shopTypeName).join(t('、', ', ')), isPublic && !everyShop && (days === 'all' ? region.rated ? t('近一年', 'last year') : t('不限时间', 'all time') : t(`近 ${days} 天`, `last ${days} days`)), isPublic && !everyShop && closureOnly && t('曾关停', 'past closures'), isPublic && everyShop && signs.length > 0 && signs.map(signName).join(t('、', ', ')), isPublic && everyShop && alerts && t('有警示', 'with a warning'), isPublic && !everyShop && later !== 'all' && (later === 'passed' ? t('后续已通过', 'passed later') : t('未见后续通过', 'no later pass')), isPublic && isEvents && eventTypes.length > 0 && eventNames(eventTypes), lookedUp.length > 0 && !hadIssue && !mine.progress && (region.rated ? t('近几次没有查到严重问题', 'no serious problems recently') : t('近几次没有黄/红牌', 'none recently yellow or red'))].filter(Boolean);
  // When the search bar is open, address and search term are already populated—no need to duplicate.
  const place = [picked.length > 0 && !barOn && zipText(picked), around && (barOn ? '' : `${nearName(around).split(',')[0]} `) + t(`${around.miles} 英里内`, `within ${around.miles} mi`), inMap && !barOn && t('地图范围内', 'map area'), !barOn && filterText && `“${filterText}”`].filter(Boolean);

  // Sort
  const me: Origin | null = located && !around?.me ? { id: 'me', ...located, label: t('我的位置', 'my location') } : null;
  const origins = [aroundOrigin, me, anchor, lastShop].filter((o, i, list): o is Origin => !!o && list.findIndex((x) => x?.id === o.id) === i);
  const originName = (o: Origin) => (o.id === 'me' || o.id === 'around' && around?.me ? t('我的位置', 'my location') : o.label);
  // Only rated regions set scores to sort by.
  const scoreOptions = region.rated && !isEvents && (scored > 0 || scoreOrder) ? [
    { id: 'high', text: raw ? t('按扣分，从少到多', 'Penalty points, low to high') : t('按分数，从高到低', 'Score, high to low') },
    { id: 'low', text: raw ? t('按扣分，从多到少', 'Penalty points, high to low') : t('按分数，从低到高', 'Score, low to high') },
  ] : [];
  const sorting = (origins.length > 0 || scoreOptions.length > 0) && (
    <SortMenu
      phone={phone}
      value={scoreOrder ?? origin?.id ?? 'default'}
      options={[{ id: 'default', text: view === 'mine' ? mine.saved ? t('按店名', 'By name') : t('按去过的次数', 'Most visited') : t('按检查时间，最近的在前', 'Latest inspection') }, ...scoreOptions, ...origins.map((o) => ({ id: o.id, text: t(`按距离，从${originName(o)}算起`, `Distance from ${originName(o)}`) }))]}
      onChange={(id) => {
        setSort(id === 'default' || id === 'high' || id === 'low' ? id : id === 'around' ? null : origins.find((o) => o.id === id) ?? null);
        setSnap((s) => (s === 'peek' ? 'half' : s)); // When drawer is pulled down, only a few rows are visible, making order unclear.
      }}
    />
  );
  if (scoreOrder) place.push((scoreOrder === 'high'
    ? raw ? t('扣分从少到多', 'fewest penalty points first') : t('分数从高到低', 'highest score first')
    : raw ? t('扣分从多到少', 'most penalty points first') : t('分数从低到高', 'lowest score first'))
    + (scored < listed.length ? t(`，没有分数的 ${listed.length - scored} 家在最后`, `, ${listed.length - scored} without a score last`) : ''));
  else if (origin && origin !== aroundOrigin) place.push(t(`由近到远，从${originName(origin)}算起`, `nearest to ${originName(origin)} first`));
  else if (around) place.push(origin ? t('由近到远', 'nearest first') : view === 'mine' ? mine.saved ? t('按店名排', 'by name') : t('去得多的在前', 'most visited first') : t('最近检查的在前', 'latest first'));

  // Conditions changed, map zooms to remaining stores
  const filters = JSON.stringify([view, isPublic ? [days, closureOnly, later, county, eventTypes, signs, alerts, shopTypes] : problemsOnly, picked, around, filterText]);
  const fitted = useRef<string | null>(null);
  const linkedUnder = useRef<string | null>(null);
  useEffect(() => {
    if (!meta) return;
    if (linkedUnder.current !== null && linkedUnder.current !== filters) setLink((l) => (l && l !== 'loading' && l.id === selected ? l : null));
    linkedUnder.current = filters;
  }, [filters, meta]);
  /** Data not complete yet; once it is, zoom once. Any map changes made by user during this period are
   * their own responsibility. */
  const refit = useRef(!!county && !selected);
  useEffect(() => {
    if (picking || !meta) return; // When you click a ZIP code on the map, don't move the cursor—click then zoom.
    // After selecting a restaurant, don't let delayed search zoom reset the map to a wider view.
    if (current && filterText) {
      fitted.current = filters;
      refit.current = false;
      return;
    }
    const changed = fitted.current !== null && fitted.current !== filters;
    if (!changed && !(refit.current && !loading)) {
      fitted.current ??= filters;
      return;
    }
    const typing = !!filterText && changed;
    const timer = setTimeout(() => {
      fitted.current = filters;
      refit.current = loading;
      // "Only viewing within map bounds" treats the map as a condition, preventing the map from panning
      // automatically
      if (!inMap) setFitKey((k) => k + 1);
    }, typing ? 500 : 0);
    return () => clearTimeout(timer);
  }, [filters, filterText, current, loading, picking, meta, inMap]);
  const hasRange = !!activeCounty || inMap || !!around || picked.length > 0;
  const clearRange = () => {
    if (isPublic) setCounty(null);
    choosePlace({});
  };
  const resetFilters = () => {
    setDays(DEFAULT_DAYS);
    setClosureOnly(false);
    setLater('all');
    setEventTypes([]);
    setSigns([]);
    setAlerts(false);
    setShopTypes([]);
    setCounty(null);
  };
  const stopped = activeCounty ? countyStatus(recent[activeCounty], window) : null;
  const empty = loading ? t('正在查询各县官方数据…', 'Loading official county data…')
    : broken ? (
      <div role="alert">
        <p>{t('没有读到官方数据，不代表没有检查记录。请稍后再试。', 'The official data could not be loaded. This does not mean there are no inspections. Please try again later.')}</p>
        <Button className="mt-3" onClick={retryAll}><IconRefresh size={16} aria-hidden />{t('重试', 'Retry')}</Button>
      </div>
    )
    : <>
        <p>{view === 'mine' ? t('已导入的餐厅中没有匹配的店。', 'No matches in your imported places.')
          : stopped?.more || (region.rated ? everyShop ? t('没有匹配的店。', 'No matching places.') : t('这段时间没有匹配的店。未列出不代表没有检查过。', 'No matches in this period. A place that is not listed may still have been inspected.') : t('当前黄红牌名单没有匹配的店。未列出不代表没有检查记录。', 'No matches in this list of yellow and red inspections. Other inspection records may exist.'))}</p>
        <div className="mt-3 flex flex-wrap justify-center gap-x-4 text-ink">
          {hasRange && <button type="button" className="min-h-10 underline underline-offset-4" onClick={clearRange}>{t('清除地点限制', 'Clear location filters')}</button>}
          {view === 'recent' && days !== 'all' && !everyShop && <button type="button" className="min-h-10 underline underline-offset-4" onClick={() => setDays('all')}>{region.rated ? t('看近一年', 'Show the last year') : t('查全部历史', 'Search all time')}</button>}
          {isPublic && everyShop && (signs.length > 0 || alerts) && <button type="button" className="min-h-10 underline underline-offset-4" onClick={() => { setSigns([]); setAlerts(false); }}>{t('看所有评级', 'All ratings')}</button>}
          {isPublic && isEvents && eventTypes.length > 0 && <button type="button" className="min-h-10 underline underline-offset-4" onClick={() => setEventTypes([])}>{t('看所有类型', 'All problem types')}</button>}
          {byShopType && shopTypes.length > 0 && <button type="button" className="min-h-10 underline underline-offset-4" onClick={() => setShopTypes([])}>{t('看所有店铺类型', 'All types of place')}</button>}
          {canFind && filterText && <button type="button" className="min-h-10 underline underline-offset-4" onClick={showBar}>{t('查官方登记的所有店', 'Search all registered places')}</button>}
          {filterText && <button type="button" className="min-h-10 underline underline-offset-4" onClick={() => setQuery('')}>{t('清除关键词', 'Clear search')}</button>}
        </div>
      </>;

  const oldServer = !HOSTED && !!meta && (meta.version ?? 1) < API_VERSION;
  const outdated = isPublic && Object.values(recent).some((s) => s.phase === 'error' && s.outdated);
  const views = <Segmented small={phone} label={t('视图', 'View')} value={view} onChange={switchView} options={[['recent', everyShop ? t('全部店铺', 'All places') : days === 'all' && !region.rated ? t('历史问题', 'Past issues') : t('近期问题', phone ? 'Issues' : 'Recent issues')], ['mine', t('我去过的', 'My visits')]]} />;
  // With one county there is nothing to choose, only a failed load to retry.
  const chips = (!region.rated || !broken && counties.some((c) => latest.state[c.id]?.phase === 'error')) && <CountyChips counties={counties} states={recent} counts={counts} days={window} value={county} onChange={setCounty} onRetry={retry} />;
  const changed = (everyShop ? [shopTypes.length > 0, signs.length > 0, alerts] : [byShopType && shopTypes.length > 0, days !== DEFAULT_DAYS, closureOnly, later !== 'all', !!county, isEvents && eventTypes.length > 0]).filter(Boolean).length;
  const reset = changed > 0 && <button type="button" className="min-h-9 text-sm font-semibold underline underline-offset-4" onClick={resetFilters}>{t('恢复默认筛选', 'Reset filters')}</button>;
  const shopTypeFilter = byShopType && <TypeFilter counts={shopTypeCount} value={shopTypes} onChange={setShopTypes} />;
  const conditions = isPublic && (everyShop ? (
    <>
      {shopTypeFilter}
      <SignFilter counts={signCount} value={signs} onChange={setSigns} />
      <Switch checked={alerts} onChange={setAlerts}>{t('只看有警示的：最近不合格或关停', 'Only with a warning: failed recently or closed')}</Switch>
      {reset}
    </>
  ) : (
    <>
      <Segmented small label={t('时间范围', 'Time range')} value={days} onChange={setDays} options={[['7', t('7 天', '7 days')], ['30', t('30 天', '30 days')], ['90', t('90 天', '90 days')], ['all', region.rated ? t('1 年', '1 year') : t('不限', 'All')]]} />
      {shopTypeFilter}
      {needsHistory && <AllTimeNote counties={counties} states={history.state} />}
      <div className="space-y-1">
        <p className="text-[13px] text-muted">{t('后续检查', 'Later inspection')}</p>
        <Segmented small label={t('后续检查', 'Later inspection')} value={later} onChange={setLater} options={[['all', t('全部', 'All')], ['passed', t('已通过', 'Passed')], ['open', t('未见通过', 'No pass yet')]]} />
      </div>
      {isEvents && <EventFilter counts={typeCounts} value={eventTypes} onChange={setEventTypes} />}
      <Switch checked={closureOnly} onChange={setClosureOnly}>{t('只看期间曾关停的', 'Closed at least once in this period')}</Switch>
      {reset}
    </>
  ));
  const coverage = isPublic && !broken && <Coverage counties={counties} states={recent} value={county} days={window} />;
  const notes = <DataNotes counties={counties} states={recent} days={window} latest={latest.state} events={isEvents} raw={raw} suggest={!!meta?.suggest} />;
  const status = (
    <p className="text-[13px] text-muted" role="status">
      <span className="block">{near && listed.length > 0 && t('拼写相近的有 ', 'Similar matches: ')}<b className="font-semibold text-ink">{broken ? t('数据加载失败', 'Could not load the data') : <><Count value={listed.length} still={!!query || (phone && !!current)} /> {t('家', listed.length === 1 ? 'place' : 'places')}</>}</b>{when.map((x) => ' · ' + x)}{loading && t(' · 查询中…', ' · Loading…')}</span>
      {place.length > 0 && <span className="block truncate">{place.join(' · ')}</span>}
      {isPublic && later === 'all' && passed > 0 && <span className="block">{t(`其中 ${passed} 家后续已通过`, `${passed} passed a later inspection`)}</span>}
      {oldServer && !outdated && <b className="block font-semibold whitespace-normal text-alarm">{t('server.py 还是旧版，有些内容会缺。请在电脑上重启它，再刷新。', 'server.py is an old version, so some details are missing. Restart it on the computer, then reload.')}</b>}
      {outdated && <b className="block font-semibold whitespace-normal text-alarm">{t('server.py 还是旧版，这里只有最近 90 天。请在电脑上重启它，再刷新。', 'server.py is an old version, so only the last 90 days are shown. Restart it on the computer, then reload.')}</b>}
    </p>
  );
  const official: Official | null = canFind ? {
    counties,
    entries: directory.entries,
    loaded: meta?.directory ? directory.state : 'ready',
    center: (): Point | null => bounds && [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2],
    history: searched,
    onClearHistory: () => setSearched(NO_SHOPS),
    onOpen: openFound,
  } : null;
  const bar = (
    <SearchBar
      ref={search}
      text={query}
      issues={isPublic}
      loading={loading}
      onText={setQuery}
      shops={filterText ? listed : NOTHING}
      suggest={!!meta?.suggest}
      onShop={select}
      inside={inside}
      onInside={openInside}
      near={around}
      onNear={(n) => choosePlace({ around: n })}
      miles={miles}
      onMiles={changeMiles}
      picked={picked}
      onPicked={(codes) => choosePlace({ picked: codes })}
      onPickOnMap={() => { choosePlace({ picked }); startPicking(); }}
      onDropPin={() => { choosePlace({}); startPlacing(); }}
      inMap={inMap}
      onInMap={(v) => choosePlace({ inMap: v })}
      onHide={() => setBar(false)}
      official={official}
    />
  );
  /** Start by hiding the details and showing the list so the map can display the location. */
  const asking = { ...match, open: (which: Parameters<typeof match.open>[0]) => {
    select(null);
    setListShut(false);
    setFolded(false);
    setSnap('full'); // On mobile, it's mostly a list of spots; scroll down to see the map.
    match.open(which);
  } };
  const own = !isPublic && meta && <Mine meta={meta} mine={mine} match={asking} loaded={directory.state} onReload={() => setListTry((n) => n + 1)} phone={phone} page={minePage} onPage={setMinePage} onGrow={() => setSnap('full')} onImported={() => setFitKey((k) => k + 1)} />;
  const onlyBad = !isPublic && (hadIssue > 0 || problemsOnly) && <Switch checked={problemsOnly} onChange={setProblemsOnly} end>{region.rated ? t(`只看查到过问题的 ${hadIssue} 家`, `With problems only (${hadIssue})`) : t(`只看有过黄/红牌的 ${hadIssue} 家`, `Yellow or red only (${hadIssue})`)}</Switch>;
  const rows = <PlaceList places={listed} query={filterText} near={near} selected={current?.key ?? selected ?? carded} lift={!!carded} order={scoreOrder ?? (origin ? `${origin.id} ${origin.lat} ${origin.lng}` : '')} empty={empty} onSelect={select} onHover={setHovered} />;

  // Drawer on mobile shows only half-screen: one row for toggle and buttons, one for instructions, rest
  // for the list.
  const matcher = matching && <Matcher match={match} phone={phone} onHover={setHovered} onGrow={() => setSnap('full')} />;
  const pocket = matcher || (
    <>
      <h1 className="sr-only">{region.heading()}</h1>
      <div className="space-y-2 px-4 pb-2">
        <div className="flex items-center gap-2">
          {views}
          <span className="flex-1" />
          {listing && sorting}
          {isPublic && <FilterSheet open={folded} onOpen={setFolded} changed={changed} title={t('筛选', 'Filters')} done={broken ? t('完成', 'Done') : t(`看 ${listed.length} 家`, `Show ${count(listed.length, 'place')}`)}>
            {chips}
            <div className="space-y-3">{conditions}</div>
          </FilterSheet>}
        </div>
      </div>
      {own}
      {listing && <div className="px-4 pb-2"><div className="flex items-center gap-2"><div className="min-w-0 flex-1">{status}</div>{onlyBad}</div>{snap !== 'peek' && <>{coverage}{notes}</>}</div>}
      {listing && rows}
    </>
  );
  const panel = (
    <>
      <div className="space-y-3 px-4 pt-4 pb-3">
        <header className="flex items-center">
          <h1 className="flex-1 truncate text-base font-bold">{region.heading()}</h1>
          <span className="-mr-2 flex">
            <IconButton id="list-shut" label={t('收起列表', 'Collapse list')} onClick={(e) => foldList(true, e.detail === 0)}><IconLayoutSidebarLeftCollapse size={20} /></IconButton>
          </span>
        </header>
        {meta?.demo && <p className="rounded-lg bg-sunken px-3 py-2 text-[13px]">{t('演示模式：店名和检查结果都是虚构的。', 'Demo mode: all names and results are made up.')}</p>}
        {!matching && views}
      </div>
      {matcher || <>
      {isPublic ? <div className="shrink-0 space-y-2 px-4 pb-3">{chips}{coverage}</div> : own}
      {listing && (
        <div className="space-y-1 px-4 pb-1">
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1">{status}</div>
            {onlyBad}
            {sorting}
            {isPublic && <Filters changed={changed}>{conditions}</Filters>}
          </div>
          {notes}
        </div>
      )}
      {listing && rows}
      </>}
    </>
  );
  /** Switch view without changing filters. Open restaurants might have no selected issues; keep the
   * detail panel open when navigating from links. */
  const turnTo = (to: Angle) => {
    if (to === 'event' && (eventTypes.length || region.rated) && current && !group) setLink((l) => l ?? { id: current.key, health: lastHealth(current.key) });
    startTransition(() => setAngle(to));
  };
  const currentState = current && region.rated ? latest.state[current.county] : undefined;
  const shown = part ?? current;
  const currentType = shown?.id && currentState?.phase === 'ready' ? typeIn(currentState.data.shops ?? [], shown.id) : undefined;
  const detail = current && group && !part ? <GroupDetail key={current.key} place={current} rest={rest} sheet={phone} onPick={setSelected} onClose={close} />
    : current && shown && <Detail key={shown.key} place={shown} onBack={part && group && (() => setSelected(group.key))} county={counties.find((c) => c.id === current.county)} estimates={estimates} raw={raw} type={currentType} sheet={phone} events={isEvents} onFlip={(events) => turnTo(events ? 'event' : 'score')} onClose={close} onChoose={(id) => mine.choose(current.key, id)} asking={mine.asking.has(current.key)} onAsk={() => mine.lookupOne(current.key)} />;

  // Show list later. On mobile, when drawer is fully open, there's no space next to the magnifier until
  // drawer is closed.
  const showTip = tipOpen && canFind && !barOn && !loading && !picking && !placing && !(phone && snap === 'full');
  useEffect(() => { if (showTip) setTipSeen(true); }, [showTip, setTipSeen]);

  return (
    <main className="relative h-full overflow-hidden" style={{ '--map-right': phone ? '0px' : `${rightRoom}px`, '--map-bottom': phone ? `${Math.min(snapHeight(snap), snapHeight('half'))}px` : '0px' } as React.CSSProperties}>
      <MapBoundary>
        <Suspense>
          <MapCanvas places={matching ? match.pins : pins} selected={current?.key ?? selected} hovered={hovered} carded={carded} phone={phone} theme={theme} look={look} language={lang} padding={padding} zips={zips} picked={matching ? NO_ZIPS : picked} picking={picking} near={matching ? match.ring : around} placing={placing ? Number(miles) : null} fitKey={matching ? -match.turn : fitKey} onMoved={() => { refit.current = false; }} onZip={toggleZip} onDropped={dropPin} onOpen={select} onSelect={matching ? (key) => { if (key) match.tapPin(key); } : phone ? tapPin : select} onBounds={setBounds} onBaseMapFailed={() => toast(t('底图没有加载出来，店的位置仍然准确。', 'The base map did not load. Place locations are still accurate.'))} onLocated={setLocated} onLocateFailed={() => toast(t('拿不到你的位置，请在浏览器里允许这个页面使用位置。', 'Your location is not available. Allow this page to use it in your browser.'))} />
        </Suspense>
      </MapBoundary>
      {phone ? (
        <Sheet snap={snap} onSnap={setSnap}>
          {/* Keep the list mounted so scroll position is preserved on return */}
          <div className={detail ? 'hidden' : 'flex min-h-0 flex-1 flex-col'}>{pocket}</div>
          {detail}
        </Sheet>
      ) : (
        <>
          <Panel side="left" label={t('列表', 'List')} limit={LIST} size={listSize} onSize={setListSize} className={clsx('list-panel', listShut && 'shut', single && 'invisible')}>{panel}</Panel>
          {listShut && !single && (
            <div className="fade absolute top-3 left-3 z-10"><div className="glass rounded-xl">
              <button id="list-open" type="button" aria-label={listing && !broken ? t(`展开列表，${listed.length} 家`, `Show list, ${count(listed.length, 'place')}`) : t('展开列表', 'Show list')} title={t('展开列表', 'Show list')} className="float-button flex h-10 items-center gap-2 px-3 font-semibold" onClick={(e) => foldList(false, e.detail === 0)}>
                <IconLayoutSidebarLeftExpand size={20} />{listing && !broken ? t(`${listed.length} 家`, count(listed.length, 'place')) : t('列表', 'List')}
              </button>
            </div></div>
          )}
          {detail && <Panel ref={detailBox} side={single ? 'left' : 'right'} label={t('明细', 'Details')} limit={DETAIL} size={detailSize} onSize={setDetailSize} className="enter">{detail}</Panel>}
        </>
      )}
      {showSearch && !picking && !placing && (
        <div className="pointer-events-none absolute top-1 z-30 flex justify-center px-2 md:top-3 md:px-3" style={{ left: phone ? 0 : leftRoom, right: phone ? 0 : rightRoom + 50 }}>
          <div className="fade pointer-events-auto w-full max-w-[520px]">{bar}</div>
        </div>
      )}
      {!picking && !placing && (
        // When drawer is fully extended on mobile, only 56px of top is visible: two buttons in a row; search
        // panel overflows, so it's collapsed first
        <div className={clsx('float-spot', showSearch && 'under-bar', showSearch && phone && snap === 'full' && 'hidden')}>
          <div className={clsx('glass divide-ink/15 rounded-xl', phone && snap === 'full' ? 'flex divide-x' : 'divide-y')}>
            {listing && !barOn && !matching && <button type="button" aria-label={t('显示搜索栏', 'Show search bar')} title={t('搜索（/）', 'Search (/)')} className="float-button flex size-10 items-center justify-center" onClick={showBar}><IconSearch size={20} /></button>}
            <Settings angle={angle} onAngle={turnTo} language={chosenLang} onLanguage={chooseLang} miles={miles} onMiles={changeMiles} theme={chosen} onTheme={setChosen} look={look} onLook={setLook} barFirst={barFirst} onBarFirst={setBarFirst} estimates={estimates} onEstimates={setEstimates} raw={raw} onRaw={setRaw} />
          </div>
          {showTip && (
            <div className="floating fade absolute top-0 right-full mr-2 flex w-max max-w-[calc(100vw-76px)] items-center rounded-xl pl-3">
              <button type="button" className="min-h-10 text-left text-[13px] font-semibold" onClick={showBar}>{region.rated ? t('按店名、地址或邮编找店', 'Find a place by name, address or ZIP') : t('能查任意一家店，不只黄红牌', 'Look up any place, not only yellow or red')}</button>
              <IconButton label={t('知道了', 'Dismiss')} onClick={() => setTipOpen(false)}><IconX size={16} /></IconButton>
            </div>
          )}
        </div>
      )}
      {picking && (
        <div className="pointer-events-none absolute top-1 z-30 flex justify-center px-2 md:top-3 md:px-3" style={{ left: phone ? 0 : listRoom, right: phone ? 0 : 50 }}>
          <div className="fade pointer-events-auto w-full max-w-[520px]">
            <PickBar zips={zips} picked={picked} focus={!phone} onAdd={addZips} onRemove={toggleZip} onDone={stopPicking} />
          </div>
        </div>
      )}
      {placing && (
        <div className="pointer-events-none absolute top-1 z-30 flex justify-center px-2 md:top-3 md:px-3" style={{ left: phone ? 0 : leftRoom, right: phone ? 0 : rightRoom }}>
          <div className="fade pointer-events-auto w-full max-w-[420px]"><PinBar onCancel={stopPlacing} /></div>
        </div>
      )}
      <Toaster theme={theme} icons={{ success: <IconCheck size={18} /> }} position="top-center" offset={{ top: showSearch ? 76 : 24 }} mobileOffset={{ top: showSearch ? 64 : 16 }} />
    </main>
  );
}
