import { IconLayoutSidebarLeftCollapse, IconLayoutSidebarLeftExpand, IconSearch } from '@tabler/icons-react';
import clsx from 'clsx';
import { Component, lazy, type ReactNode, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { toast, Toaster } from 'sonner';
import { AllTimeNote, CountyChips, countyStatus, Coverage, DataNotes } from './components/Counties';
import { Detail } from './components/Detail';
import { FilterSheet } from './components/FilterSheet';
import { Filters } from './components/Filters';
import { Mine } from './components/Mine';
import { DETAIL, fitWidth, LIST, needsSinglePanel, Panel, type Size } from './components/Panel';
import { PlaceList } from './components/PlaceList';
import { type Official, SearchBar } from './components/SearchBar';
import { PickBar } from './components/PickBar';
import { Settings } from './components/Settings';
import { Sheet, type Snap, snapHeight } from './components/Sheet';
import { Count, IconButton, Segmented, Switch } from './components/ui';
import { API_VERSION, getHealth, getMeta, HOSTED, lastHealth } from './lib/api';
import { type Entry, loadDirectory, type Loaded, type Point } from './lib/directory';
import { remember } from './lib/find';
import { useLang, useMedia, useMine, useRecent, useStored, useWindowSize } from './lib/hooks';
import { count, t } from './lib/lang';
import { filterNear, type Near, nearName } from './lib/near';
import { type Later, linkedPlace, mergeHistory, openingHealth, recentPlaces, visitedPlaces, withPoint } from './lib/places';
import { countyCounts, DEFAULT_DAYS, forCounty, inBounds, matchPlaces } from './lib/results';
import type { County, Health, Meta, Place, RecentState, Shop } from './lib/types';
import { readUrl, useUrl } from './lib/url';
import { filterByZip, loadZips, type Zips, zipText } from './lib/zips';
import type { Bounds } from './map/engine';
import { fetchStyle, type Look, type Theme } from './map/style';

const MapCanvas = lazy(() => import('./components/MapCanvas'));
const NONE: County[] = [];
const NOTHING: Place[] = [];
const NO_SHOPS: Shop[] = [];
type View = 'recent' | 'mine';

/** 浏览器不支持 WebGL 时地图出错，列表和明细仍然能用 */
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
  const [days, setDays] = useStored<string>('days', DEFAULT_DAYS);
  const [closureOnly, setClosureOnly] = useStored('closureOnly', false);
  const [hidePassed] = useStored('hidePassed', false); // 旧版的开关，只用来沿用以前的选择
  const [later, setLater] = useStored<Later>('later', hidePassed ? 'open' : 'all');
  const [problemsOnly, setProblemsOnly] = useState(false);
  const [pickedCounty, setCounty] = useState<string | null>(() => readUrl().county);
  const [query, setQuery] = useState('');
  const [inMap, setInMap] = useState(false);
  const [bounds, setBounds] = useState<Bounds | null>(null);
  const [selected, setSelected] = useState<string | null>(() => readUrl().shop);
  const openingLink = useRef(selected);
  /** 从搜索或分享链接打开的一家店，它不一定在名单里。关掉明细就从地图上拿走 */
  const [link, setLink] = useState<{ id: string; health: Health | null } | 'loading' | null>(selected ? 'loading' : null);
  const [directory, setDirectory] = useState<{ entries: Entry[]; state: Loaded }>({ entries: [], state: 'loading' });
  const [searched, setSearched] = useStored<Shop[]>('searched', NO_SHOPS);
  const [hovered, setHovered] = useState<string | null>(null);
  /** 手机上点了地图图标的店，先出小卡片，再点才进明细 */
  const [carded, setCarded] = useState<string | null>(null);
  const [zips, setZips] = useState<Zips | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [picking, setPicking] = useState(false);
  const [fitKey, setFitKey] = useState(0);
  const [folded, setFolded] = useState(false);
  const [barFirst, setBarFirst] = useStored('barFirst', false);
  const [barOn, setBar] = useState(barFirst);
  const [estimates, setEstimates] = useStored('estimates', true);
  /** 按这个地点找附近的店。和邮编、地图范围一次只用一种 */
  const [around, setAround] = useState<Near | null>(null);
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
  /** 电脑上把左侧列表收起来，只留一个小按钮 */
  const [listShut, setListShut] = useStored('listShut', false);
  const listWidth = fitWidth(listSize.w, LIST);
  /** 左边被列表（或收起后的小按钮）占掉的宽度，上方的搜索栏要让开 */
  const listRoom = listShut ? 116 : listWidth + 12;
  const detailWidth = fitWidth(detailSize.w, DETAIL);

  const loadMeta = useCallback(() => {
    getMeta().then(setMeta, (e: Error) => toast.error(e.message, { duration: Infinity, action: { label: t('重试', 'Retry'), onClick: loadMeta } }));
  }, []);
  useEffect(loadMeta, [loadMeta]);
  useEffect(() => {
    const id = openingLink.current;
    if (id) getHealth(id, true).then((health) => setLink({ id, health }), () => setLink({ id, health: null }));
  }, []);
  useEffect(() => {
    document.documentElement.lang = lang === 'zh' ? 'zh-Hans' : 'en';
    document.title = t('湾区餐厅卫生检查地图', 'Bay Area restaurant inspection map');
  }, [lang]);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    fetchStyle(theme, look).catch(() => {});
  }, [theme, look]);

  // 文件没拖准时，别让浏览器把页面换成那个文件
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
  // 网址里的县名可能是错的
  const county = !meta || counties.some((c) => c.id === pickedCounty && c.recent) ? pickedCounty : null;
  const latest = useRecent(counties);
  const history = useRecent(days === 'all' ? counties : NONE, true);
  const { state: recent, retry } = days === 'all' ? history : latest;
  const mine = useMine();
  const listing = view === 'recent' || !!mine.imported && (mine.imported.places.length > 0 || !mine.imported.unresolved);
  const showSearch = barOn && listing;
  // 打开搜索栏才取店名表，之后打字都在浏览器里比对
  const canFind = !!meta?.find && view === 'recent';
  useEffect(() => {
    if (canFind && barOn && meta?.directory) return loadDirectory(meta.directory, !meta.demo, (entries, state) => setDirectory({ entries, state }));
  }, [canFind, barOn, meta]);
  const window = days === 'all' ? null : Number(days);

  // ---------- 要显示的店 ----------
  const matched = useMemo(() => {
    if (view === 'mine') return visitedPlaces(mine.imported?.places ?? [], mine.results, problemsOnly, estimates);
    const ready = (s: RecentState | undefined) => (s?.phase === 'ready' ? s.data : null);
    const items = counties.flatMap((c) => (window === null ? mergeHistory(ready(latest.state[c.id]), ready(history.state[c.id])) : ready(latest.state[c.id])?.items ?? []));
    return recentPlaces(items, { days: window, closureOnly, later });
  }, [view, mine.imported, mine.results, problemsOnly, estimates, counties, latest.state, history.state, window, closureOnly, later, lang]);
  const all = useMemo(() => (around ? filterNear(matched, around) : zips && picked.length ? filterByZip(matched, picked, zips) : matched), [matched, picked, zips, around, lang]);
  const { places: hits, near, filterText } = useMemo(() => matchPlaces(all, query), [all, query]);
  const activeCounty = view === 'recent' ? county : null;
  const onMap = useMemo(() => forCounty(hits, activeCounty), [hits, activeCounty]);
  const visible = useMemo(() => inBounds(hits, inMap ? bounds : null), [hits, inMap, bounds]);
  const counts = useMemo(() => countyCounts(visible), [visible]);
  const listed = useMemo(() => visible === hits ? onMap : forCounty(visible, activeCounty), [visible, hits, onMap, activeCounty]);
  const passed = useMemo(() => listed.filter((p) => p.passedOn).length, [listed]);
  // 拖动地图不会关掉明细，但搜索、县或时间筛选排除的店不能留在屏幕上。
  // 分享链接打开的店例外，名单里没有也显示，换了筛选条件才拿掉。
  const linked = useMemo(() => (view === 'recent' && link && link !== 'loading' && link.health ? linkedPlace(link.id, link.health) : null), [view, link, lang]);
  const pins = useMemo(() => (linked && !onMap.some((p) => p.key === linked.key) ? [...onMap, linked] : onMap), [onMap, linked]);
  const current = useMemo(() => pins.find((p) => p.key === selected) ?? null, [pins, selected]);
  const single = !phone && !!current && needsSinglePanel(innerWidth, listRoom, detailWidth);
  const leftRoom = single ? detailWidth + 12 : listRoom;
  const rightRoom = current && !single ? detailWidth + 12 : 0;
  const loading = view === 'recent' && (!meta || counties.some((c) => c.recent && (
    (recent[c.id]?.phase ?? 'loading') === 'loading' ||
    (window === null && recent[c.id]?.phase === 'error' && (latest.state[c.id]?.phase ?? 'loading') === 'loading')
  )));

  // ---------- 操作 ----------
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
  /** 从搜索里打开一家店。名单里没有的，明细开着时才画在地图上 */
  const openFound = (s: Shop) => {
    select(s.id);
    setSearched(remember(searched, s));
    if (onMap.some((p) => p.key === s.id)) return;
    const shown = lastHealth(s.id);
    setLink({ id: s.id, health: shown ? withPoint(shown, s) : openingHealth(s) });
    const update = (h: Health) => h.restaurant?.name && setLink((l) => (l && l !== 'loading' && l.id === s.id ? { id: s.id, health: withPoint(h, s) } : l));
    getHealth(s.id, true).then(update, () => {}); // 失败由明细里显示
  };
  const tapPin = useCallback((key: string | null) => {
    select(null);
    // 点的是搜出来的那家自己的图标：从明细换成小卡片，图标还要在
    if (key) setLink((l) => l ?? (linkedNow.current?.id === key ? linkedNow.current : null));
    setCarded(key);
    if (key) setSnap('peek'); // 抽屉收低，给卡片让位置
  }, [select]);
  useEffect(() => {
    if (carded && !pins.some((p) => p.key === carded)) setCarded(null);
    // 直接打开含 shop 的链接时才需等待名单。已显示过的店被筛掉后立即清掉网址。
    if (current) openingLink.current = null;
    if (!selected || current) return;
    if (openingLink.current === selected) {
      if (loading || link === 'loading') return;
      toast(t('没能打开链接里的店，请稍后再试。', 'Could not open the place in this link. Please try again later.'));
    }
    select(null);
  }, [selected, current, loading, link, carded, pins, select]);
  useUrl(view === 'recent', county, selected, select);
  const close = useCallback((byKey: boolean) => {
    const key = selected;
    const box = detailBox.current;
    const done = () => {
      // 窄窗口里列表要先换回来，才能接住键盘焦点
      flushSync(() => { setSelected((now) => (now === key ? null : now)); setLink((l) => (l && l !== 'loading' && l.id === key ? null : l)); });
      requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-place="${CSS.escape(key ?? '')}"]`)?.focus({ preventScroll: true, focusVisible: byKey } as FocusOptions));
    };
    if (box && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const fade = box.animate([{}, { opacity: 0, transform: 'translateX(12px)' }], { duration: 120, easing: 'ease-in', fill: 'forwards' });
      // 淡出时又点了另一家，面板会留着，要把样式还原
      fade.onfinish = () => { done(); requestAnimationFrame(() => fade.cancel()); };
    } else done();
  }, [selected]);
  const switchView = (v: View) => {
    setView(v);
    select(null);
    setQuery('');
    if (inMap) setFitKey((k) => k + 1); // 平时由下面的条件变化触发
  };
  const needZips = useCallback(() => {
    loadZips().then(setZips, () => toast.error(t('邮编边界没有加载出来，请检查网络后再试。', 'ZIP boundaries did not load. Check your connection and try again.')));
  }, []);
  /** 平时只有放大镜，点了才出现。iPhone 只在点击的当下允许弹键盘，所以要马上画出来再聚焦 */
  const showBar = useCallback(() => {
    flushSync(() => setBar(true));
    search.current?.focus();
  }, []);
  /** 地点一次只用一种，选了新的就去掉别的 */
  const choosePlace = (next: { around?: Near | null; picked?: string[]; inMap?: boolean }) => {
    setAround(next.around ?? null);
    setPicked(next.picked ?? []);
    setInMap(!!next.inMap);
    if (next.picked?.length) needZips();
    // 地址比县更具体；不去掉的话，选的县不对就一家都没有
    if (next.around || next.picked?.length) setCounty(null);
  };
  const changeMiles = (v: string) => {
    setMiles(v);
    setAround((n) => n && { ...n, miles: Number(v) });
  };
  const foldList = (shut: boolean, byKey: boolean) => {
    setListShut(shut);
    // 点过的按钮藏起来了，焦点交给另一个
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
  const addZips = (codes: string[]) => {
    setPicked((old) => [...new Set([...old, ...codes])]);
    setFitKey((k) => k + 1);
  };
  const toggleZip = (code: string) => setPicked((old) => (old.includes(code) ? old.filter((z) => z !== code) : [...old, code]));
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      const typing = (e.target as HTMLElement).matches('input, textarea');
      if (e.key === '/' && !typing && !picking && listing) {
        e.preventDefault();
        showBar();
      } else if (e.key === 'Escape' && picking) stopPicking();
      else if (e.key === 'Escape' && selected) close(true);
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [close, selected, picking, stopPicking, showBar, listing]);

  const padding = useMemo(() => (phone
    ? { top: picking ? 130 : showSearch ? 76 : 40, right: 30, left: 30, bottom: Math.min(snapHeight(snap), snapHeight('half')) + 20 }
    : { top: picking ? 130 : showSearch ? 88 : 50, bottom: 60, left: listShut && !single ? 60 : leftRoom + 38, right: rightRoom + 60 }), [phone, snap, single, listShut, leftRoom, rightRoom, showSearch, picking]);

  // ---------- 面板 ----------
  const countyName = county && counties.find((c) => c.id === county)?.name.replace(/ County$/, '');
  const when = [phone && view === 'recent' && countyName, view === 'recent' && (days === 'all' ? t('不限时间', 'all time') : t(`近 ${days} 天`, `last ${days} days`)), view === 'recent' && closureOnly && t('曾关停', 'past closures'), view === 'recent' && later !== 'all' && (later === 'passed' ? t('后续已通过', 'passed later') : t('未见后续通过', 'no later pass'))].filter(Boolean);
  // 搜索栏开着时，地址和搜索词已经写在里面，这里不重复
  const place = [picked.length > 0 && !barOn && zipText(picked), around && (barOn ? '' : `${nearName(around).split(',')[0]} `) + t(`${around.miles} 英里内`, `within ${around.miles} mi`), inMap && !barOn && t('地图范围内', 'map area'), !barOn && filterText && `“${filterText}”`].filter(Boolean);

  // ---------- 条件变了，地图缩放到剩下的店 ----------
  const filters = JSON.stringify([view, view === 'recent' ? [days, closureOnly, later, county] : problemsOnly, picked, around, filterText]);
  const fitted = useRef<string | null>(null);
  const linkedUnder = useRef<string | null>(null);
  useEffect(() => {
    if (!meta) return;
    if (linkedUnder.current !== null && linkedUnder.current !== filters) setLink(null);
    linkedUnder.current = filters;
  }, [filters, meta]);
  /** 数据还没到齐，到齐后再缩放一次；用户这期间自己动过地图就算了 */
  const refit = useRef(!!county && !selected);
  useEffect(() => {
    if (picking || !meta) return; // 在地图上点选邮编时别乱动，点完再缩放
    // 输入后马上点了某一家，不能让延迟执行的搜索缩放又把地图拉远。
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
      // “只看地图范围内”是拿地图当条件，地图就不能自己动
      if (!inMap) setFitKey((k) => k + 1);
    }, typing ? 500 : 0);
    return () => clearTimeout(timer);
  }, [filters, filterText, current, loading, picking, meta, inMap]);
  const hasRange = !!activeCounty || inMap || !!around || picked.length > 0;
  const clearRange = () => {
    if (view === 'recent') setCounty(null);
    choosePlace({});
  };
  const resetFilters = () => {
    if (view === 'mine') setProblemsOnly(false);
    else {
      setDays(DEFAULT_DAYS);
      setClosureOnly(false);
      setLater('all');
      setCounty(null);
    }
  };
  const stopped = activeCounty ? countyStatus(recent[activeCounty], window) : null;
  const empty = loading ? t('正在查询各县官方数据…', 'Loading official county data…')
    : view === 'mine' && !mine.imported ? t('导入后，这里会列出你去过的店。', 'Places you visited will be listed here after import.')
      : view === 'mine' && !mine.imported?.places.length && mine.imported?.unresolved ? (mine.naming ? t('正在查店名，查到的餐厅会列在这里。', 'Looking up names. Restaurants will appear here.') : t('查完店名，这里会列出其中的餐厅。', 'Restaurants will be listed here once names are looked up.'))
      : <>
        <p>{view === 'mine' ? t('已导入的餐厅中没有匹配的店。', 'No matches in your imported places.')
          : stopped?.more || t('当前黄红牌名单没有匹配的店。未列出不代表没有检查记录。', 'No matches in this list of yellow and red inspections. Other inspection records may exist.')}</p>
        <div className="mt-3 flex flex-wrap justify-center gap-x-4 text-ink">
          {hasRange && <button type="button" className="min-h-10 underline underline-offset-4" onClick={clearRange}>{t('清除地点限制', 'Clear location filters')}</button>}
          {view === 'recent' && days !== 'all' && <button type="button" className="min-h-10 underline underline-offset-4" onClick={() => setDays('all')}>{t('查全部历史', 'Search all time')}</button>}
          {canFind && filterText && <button type="button" className="min-h-10 underline underline-offset-4" onClick={showBar}>{t('查官方登记的所有店', 'Search all registered places')}</button>}
          {filterText && <button type="button" className="min-h-10 underline underline-offset-4" onClick={() => setQuery('')}>{t('清除关键词', 'Clear search')}</button>}
        </div>
      </>;

  const oldServer = !HOSTED && !!meta && (meta.version ?? 1) < API_VERSION;
  const outdated = view === 'recent' && Object.values(recent).some((s) => s.phase === 'error' && s.outdated);
  const views = <Segmented small={phone} label={t('视图', 'View')} value={view} onChange={switchView} options={[['recent', days === 'all' ? t('历史问题', 'Past issues') : t('近期问题', 'Recent issues')], ['mine', t('我去过的', 'My visits')]]} />;
  const chips = <CountyChips counties={counties} states={recent} counts={counts} days={window} value={county} onChange={setCounty} onRetry={retry} />;
  const changed = (view === 'recent' ? [days !== DEFAULT_DAYS, closureOnly, later !== 'all', !!county] : [problemsOnly]).filter(Boolean).length;
  const reset = changed > 0 && <button type="button" className="min-h-9 text-sm font-semibold underline underline-offset-4" onClick={resetFilters}>{t('恢复默认筛选', 'Reset filters')}</button>;
  const conditions = view === 'recent' && (
    <>
      <Segmented small label={t('时间范围', 'Time range')} value={days} onChange={setDays} options={[['7', t('7 天', '7 days')], ['30', t('30 天', '30 days')], ['90', t('90 天', '90 days')], ['all', t('不限', 'All')]]} />
      {days === 'all' && <AllTimeNote counties={counties} states={history.state} />}
      <div className="space-y-1">
        <p className="text-[13px] text-muted">{t('后续检查', 'Later inspection')}</p>
        <Segmented small label={t('后续检查', 'Later inspection')} value={later} onChange={setLater} options={[['all', t('全部', 'All')], ['passed', t('已通过', 'Passed')], ['open', t('未见通过', 'No pass yet')]]} />
      </div>
      <Switch checked={closureOnly} onChange={setClosureOnly}>{t('只看期间曾关停的', 'Closed at least once in this period')}</Switch>
      {reset}
    </>
  );
  const coverage = view === 'recent' && <Coverage counties={counties} states={recent} value={county} days={window} />;
  const notes = <DataNotes counties={counties} states={recent} days={window} latest={latest.state} />;
  const status = (
    <p className="text-[13px] text-muted" role="status">
      <span className="block">{near && listed.length > 0 && t('拼写相近的有 ', 'Similar matches: ')}<b className="font-semibold text-ink"><Count value={listed.length} still={!!query} /> {t('家', listed.length === 1 ? 'place' : 'places')}</b>{when.map((x) => ' · ' + x)}{loading && t(' · 查询中…', ' · Loading…')}</span>
      {place.length > 0 && <span className="block truncate">{place.join(' · ')}</span>}
      {view === 'recent' && later === 'all' && passed > 0 && <span className="block">{t(`其中 ${passed} 家后续已通过`, `${passed} passed a later inspection`)}</span>}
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
      issues={view === 'recent'}
      loading={loading}
      onText={setQuery}
      shops={filterText ? listed : NOTHING}
      suggest={!!meta?.suggest}
      onShop={select}
      near={around}
      onNear={(n) => choosePlace({ around: n })}
      miles={miles}
      onMiles={changeMiles}
      picked={picked}
      onPicked={(codes) => choosePlace({ picked: codes })}
      onPickOnMap={() => { choosePlace({ picked }); startPicking(); }}
      inMap={inMap}
      onInMap={(v) => choosePlace({ inMap: v })}
      onHide={() => setBar(false)}
      official={official}
    />
  );
  const own = (part?: 'action' | 'rest') => meta && <Mine meta={meta} mine={mine} part={part} problemsOnly={problemsOnly} onProblemsOnly={setProblemsOnly} onImported={() => { setFolded(false); setFitKey((k) => k + 1); }} />;
  const rows = <PlaceList places={listed} query={filterText} near={near} selected={selected ?? carded} lift={!!carded} empty={empty} onSelect={select} onHover={setHovered} />;

  // 手机上抽屉只有半屏：一行切换和按钮，一行说明，其余都留给列表
  const pocket = (
    <>
      <h1 className="sr-only">{t('湾区餐厅卫生检查', 'Bay Area inspections')}</h1>
      <div className="space-y-2 px-4 pb-2">
        <div className="flex items-center gap-2">
          {views}
          <span className="flex-1" />
          {(view === 'recent' || mine.imported) && <FilterSheet open={folded} onOpen={setFolded} changed={changed} title={t('筛选', 'Filters')} done={t(`看 ${listed.length} 家`, `Show ${count(listed.length, 'place')}`)}>
            {view === 'recent' ? chips : own('rest')}
            {conditions ? <div className="space-y-3">{conditions}</div> : reset}
          </FilterSheet>}
        </div>
        {view === 'mine' && own('action')}
        {listing && <div>{status}{snap !== 'peek' && <>{coverage}{notes}</>}</div>}
      </div>
      {rows}
    </>
  );
  const panel = (
    <>
      <div className="space-y-3 px-4 pt-4 pb-3">
        <header className="flex items-center">
          <h1 className="flex-1 truncate text-base font-bold">{t('湾区餐厅卫生检查', 'Bay Area inspections')}</h1>
          <span className="-mr-2 flex">
            <IconButton id="list-shut" label={t('收起列表', 'Collapse list')} onClick={(e) => foldList(true, e.detail === 0)}><IconLayoutSidebarLeftCollapse size={20} /></IconButton>
          </span>
        </header>
        {meta?.demo && <p className="rounded-lg bg-sunken px-3 py-2 text-[13px]">{t('演示模式：店名和检查结果都是虚构的。', 'Demo mode: all names and results are made up.')}</p>}
        {views}
      </div>
      <div className="scroller max-h-[50%] shrink-0 space-y-3 px-4 pb-3">
        {view === 'recent' ? <div className="space-y-2">{chips}{coverage}</div> : own()}
      </div>
      {listing && (
        <div className="space-y-1 px-4 pb-1">
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1">{status}</div>
            {view === 'recent' && <Filters changed={changed}>{conditions}</Filters>}
          </div>
          {notes}
        </div>
      )}
      {rows}
    </>
  );
  const detail = current && <Detail key={current.key} place={current} county={counties.find((c) => c.id === current.county)} estimates={estimates} sheet={phone} onClose={close} onChoose={(id) => mine.choose(current.key, id)} />;

  return (
    <main className="relative h-full overflow-hidden" style={{ '--map-right': phone ? '0px' : `${rightRoom}px`, '--map-bottom': phone ? `${Math.min(snapHeight(snap), snapHeight('half'))}px` : '0px' } as React.CSSProperties}>
      <MapBoundary>
        <Suspense>
          <MapCanvas places={pins} selected={selected} hovered={hovered} carded={carded} phone={phone} theme={theme} look={look} language={lang} padding={padding} zips={zips} picked={picked} picking={picking} near={around} fitKey={fitKey} onMoved={() => { refit.current = false; }} onZip={toggleZip} onOpen={select} onSelect={phone ? tapPin : select} onBounds={setBounds} onBaseMapFailed={() => toast(t('底图没有加载出来，店的位置仍然准确。', 'The base map did not load. Place locations are still accurate.'))} onLocateFailed={() => toast(t('拿不到你的位置，请在浏览器里允许这个页面使用位置。', 'Your location is not available. Allow this page to use it in your browser.'))} />
        </Suspense>
      </MapBoundary>
      {phone ? (
        <Sheet snap={snap} onSnap={setSnap}>
          {/* 列表留着不卸载，返回时滚动位置还在 */}
          <div className={detail ? 'hidden' : 'flex min-h-0 flex-1 flex-col'}>{pocket}</div>
          {detail}
        </Sheet>
      ) : (
        <>
          <Panel side="left" label={t('列表', 'List')} limit={LIST} size={listSize} onSize={setListSize} className={clsx('list-panel', listShut && 'shut', single && 'invisible')}>{panel}</Panel>
          {listShut && !single && (
            <div className="fade absolute top-3 left-3 z-10"><div className="glass rounded-xl">
              <button id="list-open" type="button" aria-label={listing ? t(`展开列表，${listed.length} 家`, `Show list, ${count(listed.length, 'place')}`) : t('展开列表', 'Show list')} title={t('展开列表', 'Show list')} className="float-button flex h-10 items-center gap-2 px-3 font-semibold" onClick={(e) => foldList(false, e.detail === 0)}>
                <IconLayoutSidebarLeftExpand size={20} />{listing ? t(`${listed.length} 家`, count(listed.length, 'place')) : t('列表', 'List')}
              </button>
            </div></div>
          )}
          {detail && <Panel ref={detailBox} side={single ? 'left' : 'right'} label={t('明细', 'Details')} limit={DETAIL} size={detailSize} onSize={setDetailSize} className="enter">{detail}</Panel>}
        </>
      )}
      {showSearch && !picking && (
        <div className="pointer-events-none absolute top-1 z-30 flex justify-center px-2 md:top-3 md:px-3" style={{ left: phone ? 0 : leftRoom, right: phone ? 0 : rightRoom + 50 }}>
          <div className="fade pointer-events-auto w-full max-w-[520px]">{bar}</div>
        </div>
      )}
      {!picking && (
        // 手机上抽屉拉满时，上面只露出 56px：两个按钮横排；开着搜索栏时放不下，先收起
        <div className={clsx('float-spot', showSearch && 'under-bar', showSearch && phone && snap === 'full' && 'hidden')}>
          <div className={clsx('glass divide-ink/15 rounded-xl', phone && snap === 'full' ? 'flex divide-x' : 'divide-y')}>
            {listing && !barOn && <button type="button" aria-label={t('显示搜索栏', 'Show search bar')} title={t('搜索（/）', 'Search (/)')} className="float-button flex size-10 items-center justify-center" onClick={showBar}><IconSearch size={20} /></button>}
            <Settings language={chosenLang} onLanguage={chooseLang} miles={miles} onMiles={changeMiles} theme={chosen} onTheme={setChosen} look={look} onLook={setLook} barFirst={barFirst} onBarFirst={setBarFirst} estimates={estimates} onEstimates={setEstimates} />
          </div>
        </div>
      )}
      {picking && (
        <div className="pointer-events-none absolute top-1 z-30 flex justify-center px-2 md:top-3 md:px-3" style={{ left: phone ? 0 : listRoom, right: phone ? 0 : 50 }}>
          <div className="fade pointer-events-auto w-full max-w-[520px]">
            <PickBar zips={zips} picked={picked} focus={!phone} onAdd={addZips} onRemove={toggleZip} onDone={stopPicking} />
          </div>
        </div>
      )}
      <Toaster theme={theme} position="top-center" offset={{ top: showSearch ? 76 : 24 }} mobileOffset={{ top: showSearch ? 64 : 16 }} />
    </main>
  );
}
