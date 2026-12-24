import { IconLayoutSidebarLeftCollapse, IconLayoutSidebarLeftExpand, IconSearch } from '@tabler/icons-react';
import clsx from 'clsx';
import { Component, lazy, type ReactNode, Suspense, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { toast, Toaster } from 'sonner';
import { AllTimeNote, CountyChips, countyStatus, DataNotes } from './components/Counties';
import { Detail } from './components/Detail';
import { FilterSheet } from './components/FilterSheet';
import { Filters } from './components/Filters';
import { Mine } from './components/Mine';
import { DETAIL, fitWidth, LIST, Panel, type Size } from './components/Panel';
import { PlaceList } from './components/PlaceList';
import { SearchBar } from './components/SearchBar';
import { PickBar } from './components/PickBar';
import { Settings } from './components/Settings';
import { Sheet, type Snap, snapHeight } from './components/Sheet';
import { Count, IconButton, Segmented, Switch } from './components/ui';
import { API_VERSION, getMeta, HOSTED } from './lib/api';
import { useMedia, useMine, useRecent, useStored, useWindowSize } from './lib/hooks';
import { count, t, useLang } from './lib/lang';
import { filterNear, guess, type Near, nearName } from './lib/near';
import { mergeHistory, recentPlaces, visitedPlaces } from './lib/places';
import { searchPlaces } from './lib/search';
import type { County, Meta, Place, RecentState } from './lib/types';
import { readUrl, useUrl } from './lib/url';
import { filterByZip, loadZips, type Zips, zipText } from './lib/zips';
import type { Bounds } from './map/engine';
import { fetchStyle, type Theme } from './map/style';

const MapCanvas = lazy(() => import('./components/MapCanvas'));
const NONE: County[] = [];
const NOTHING: Place[] = [];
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
  const [days, setDays] = useStored('days', '30');
  const [closureOnly, setClosureOnly] = useStored('closureOnly', false);
  const [hidePassed, setHidePassed] = useStored('hidePassed', false);
  const [problemsOnly, setProblemsOnly] = useState(false);
  const [pickedCounty, setCounty] = useState<string | null>(() => readUrl().county);
  const [query, setQuery] = useState('');
  const [inMap, setInMap] = useState(false);
  const [bounds, setBounds] = useState<Bounds | null>(null);
  const [selected, setSelected] = useState<string | null>(() => readUrl().shop);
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
    document.documentElement.lang = lang === 'zh' ? 'zh-Hans' : 'en';
    document.title = t('湾区餐厅卫生检查地图', 'Bay Area restaurant inspection map');
  }, [lang]);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    fetchStyle(theme).catch(() => {});
  }, [theme]);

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
  const window = days === 'all' ? null : Number(days);

  // ---------- 要显示的店 ----------
  const matched = useMemo(() => {
    if (view === 'mine') return visitedPlaces(mine.imported?.places ?? [], mine.results, problemsOnly, estimates);
    const ready = (s: RecentState | undefined) => (s?.phase === 'ready' ? s.data : null);
    const items = counties.flatMap((c) => (window === null ? mergeHistory(ready(latest.state[c.id]), ready(history.state[c.id])) : ready(latest.state[c.id])?.items ?? []));
    return recentPlaces(items, { days: window, closureOnly, hidePassed });
  }, [view, mine.imported, mine.results, problemsOnly, estimates, counties, latest.state, history.state, window, closureOnly, hidePassed, lang]);
  const all = useMemo(() => (around ? filterNear(matched, around) : zips && picked.length ? filterByZip(matched, picked, zips) : matched), [matched, picked, zips, around, lang]);
  const counts = useMemo(() => {
    const n: Record<string, number> = {};
    for (const p of all) n[p.county] = (n[p.county] ?? 0) + 1;
    return n;
  }, [all]);
  const text = useDeferredValue(query);
  const { places: onMap, near, filterText } = useMemo(() => {
    const pool = view === 'recent' && county ? all.filter((p) => p.county === county) : all;
    const kind = guess(text);
    const found = searchPlaces(pool, kind === 'zip' ? '' : text);
    // 正在输入地址时列表先不动，除非有店的名字或地址就是这几个字，比如“7 Leaves”
    if (kind === 'zip' || (kind === 'address' && (found.near || !found.places.length))) return { places: pool, near: false, filterText: '' };
    return { ...found, filterText: text.trim() };
  }, [all, view, county, text]);
  const listed = useMemo(() => {
    if (!inMap || !bounds) return onMap;
    const [w, s, e, n] = bounds;
    return onMap.filter((p) => p.lng != null && p.lat != null && p.lng >= w && p.lng <= e && p.lat >= s && p.lat <= n);
  }, [onMap, inMap, bounds]);
  const current = useMemo(() => all.find((p) => p.key === selected) ?? null, [all, selected]);

  // ---------- 操作 ----------
  const select = useCallback((key: string | null) => {
    setSelected(key);
    setHovered(null);
    setCarded(null);
    if (key) setSnap((s) => (s === 'peek' ? 'half' : s));
  }, []);
  const tapPin = useCallback((key: string | null) => {
    select(null);
    setCarded(key);
    if (key) setSnap('peek'); // 抽屉收低，给卡片让位置
  }, [select]);
  useUrl(view === 'recent', county, selected, select);
  const close = useCallback((byKey: boolean) => {
    const key = selected;
    const box = detailBox.current;
    const done = () => setSelected((now) => (now === key ? null : now));
    if (box && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const fade = box.animate([{}, { opacity: 0, transform: 'translateX(12px)' }], { duration: 120, easing: 'ease-in', fill: 'forwards' });
      // 淡出时又点了另一家，面板会留着，要把样式还原
      fade.onfinish = () => { done(); requestAnimationFrame(() => fade.cancel()); };
    } else done();
    // 焦点回到列表里原来那一行；用鼠标或手指关的就不画键盘焦点框
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-place="${CSS.escape(key ?? '')}"]`)?.focus({ preventScroll: true, focusVisible: byKey } as FocusOptions));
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
      if (e.key === '/' && !typing && !picking) {
        e.preventDefault();
        showBar();
      } else if (e.key === 'Escape' && picking) stopPicking();
      else if (e.key === 'Escape' && selected) close(true);
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [close, selected, picking, stopPicking, showBar]);

  const padding = useMemo(() => (phone
    ? { top: picking ? 130 : barOn ? 76 : 40, right: 30, left: 30, bottom: Math.min(snapHeight(snap), snapHeight('half')) + 20 }
    : { top: picking ? 130 : barOn ? 88 : 50, bottom: 50, left: listShut ? 60 : listWidth + 50, right: current ? detailWidth + 50 : 60 }), [phone, snap, current, listShut, listWidth, detailWidth, barOn, picking]);

  // ---------- 面板 ----------
  const countyName = county && counties.find((c) => c.id === county)?.name.replace(/ County$/, '');
  const when = [phone && view === 'recent' && countyName, view === 'recent' && (days === 'all' ? t('不限时间', 'all time') : t(`${days} 天内`, `last ${days} days`)), view === 'recent' && closureOnly && t('只看关停', 'closures only'), view === 'recent' && hidePassed && t('不含已通过', 'not passed since')].filter(Boolean);
  // 搜索栏开着时，地址和搜索词已经写在里面，这里不重复
  const place = [picked.length > 0 && !barOn && zipText(picked), around && (barOn ? '' : `${nearName(around).split(',')[0]} `) + t(`${around.miles} 英里内`, `within ${around.miles} mi`), inMap && !barOn && t('地图范围内', 'map area'), !barOn && filterText && `“${filterText}”`].filter(Boolean);
  const loading = view === 'recent' && (!meta || counties.some((c) => c.recent && (recent[c.id]?.phase ?? 'loading') === 'loading'));

  // ---------- 条件变了，地图缩放到剩下的店 ----------
  const filters = JSON.stringify([view, view === 'recent' ? [days, closureOnly, hidePassed, county] : problemsOnly, picked, around, filterText]);
  const fitted = useRef<string | null>(null);
  /** 数据还没到齐，到齐后再缩放一次；用户这期间自己动过地图就算了 */
  const refit = useRef(!!county && !selected);
  useEffect(() => {
    if (picking || !meta) return; // 在地图上点选邮编时别乱动，点完再缩放
    const changed = fitted.current !== null && fitted.current !== filters;
    if (!changed && !(refit.current && !loading)) {
      fitted.current ??= filters;
      return;
    }
    const typing = !!text.trim() && changed;
    const timer = setTimeout(() => {
      fitted.current = filters;
      refit.current = loading;
      // “只看地图范围内”是拿地图当条件，地图就不能自己动
      if (!inMap) setFitKey((k) => k + 1);
    }, typing ? 500 : 0);
    return () => clearTimeout(timer);
  }, [filters, loading, picking, meta, inMap]);
  const stopped = county ? countyStatus(recent[county], window) : null;
  const empty = loading ? t('正在查询各县官方数据…', 'Loading official county data…')
    : view === 'mine' && !mine.imported ? t('导入后，这里会列出你去过的店。', 'Places you visited will be listed here after import.')
      : view === 'mine' && !mine.imported?.places.length && mine.imported?.unresolved ? (mine.naming ? t('正在查店名，查到的餐厅会列在这里。', 'Looking up names. Restaurants will appear here.') : t('查完店名，这里会列出其中的餐厅。', 'Restaurants will be listed here once names are looked up.'))
      : query || inMap || around || picked.length ? t('没有符合条件的店，试试放宽搜索、地点或半径。', 'No matches. Try a wider search, place or range.')
      : view === 'mine' ? t('没有符合条件的店。', 'No matches.')
      : stopped?.more || t('这段时间没有列出黄牌或红牌。有的县数据停更，请看图例旁的数据说明。', 'No yellow or red results in this period. Some counties have stopped updating; see the data notes next to the legend.');

  const oldServer = !HOSTED && !!meta && (meta.version ?? 1) < API_VERSION;
  const outdated = view === 'recent' && Object.values(recent).some((s) => s.phase === 'error' && s.outdated);
  const views = <Segmented small={phone} label={t('视图', 'View')} value={view} onChange={switchView} options={[['recent', t('近期问题', 'Recent issues')], ['mine', t('我去过的', 'My visits')]]} />;
  const chips = <CountyChips counties={counties} states={recent} counts={counts} days={window} value={county} onChange={setCounty} onRetry={retry} />;
  const conditions = view === 'recent' && (
    <>
      <Segmented small label={t('时间范围', 'Time range')} value={days} onChange={setDays} options={[['7', t('7 天', '7 days')], ['30', t('30 天', '30 days')], ['90', t('90 天', '90 days')], ['all', t('不限', 'All')]]} />
      {days === 'all' && <AllTimeNote counties={counties} states={history.state} />}
      <Switch checked={closureOnly} onChange={setClosureOnly}>{t('只看关停', 'Closures only')}</Switch>
      <Switch checked={hidePassed} onChange={setHidePassed}>{t('隐藏之后已通过的', 'Hide places that passed later')}</Switch>
    </>
  );
  const changed = (view === 'recent' ? [days !== 'all', closureOnly, hidePassed, phone && !!county] : [phone && problemsOnly]).filter(Boolean).length;
  // 还没有餐厅可列时，不显示搜索、筛选和“0 家”
  const listing = view === 'recent' || !!mine.imported && (mine.imported.places.length > 0 || !mine.imported.unresolved);
  const status = (
    <p className="text-[13px] text-muted" role="status">
      <span className="block truncate">{near ? t('没有完全匹配，拼写相近的有 ', 'No exact match. Similar: ') : ''}<Count value={listed.length} still={!!query} /> {t('家', listed.length === 1 ? 'place' : 'places')}{(phone ? [...when, ...place] : when).map((x) => t('，', ', ') + x)}{loading && t('，还在查询…', ', still loading…')}</span>
      {!phone && place.length > 0 && <span className="block truncate">{place.join(t('，', ', '))}</span>}
      {oldServer && !outdated && <b className="block font-semibold whitespace-normal text-alarm">{t('server.py 还是旧版，有些内容会缺。请在电脑上重启它，再刷新。', 'server.py is an old version, so some details are missing. Restart it on the computer, then reload.')}</b>}
      {outdated && <b className="block font-semibold whitespace-normal text-alarm">{t('server.py 还是旧版，这里只有最近 90 天。请在电脑上重启它，再刷新。', 'server.py is an old version, so only the last 90 days are shown. Restart it on the computer, then reload.')}</b>}
    </p>
  );
  const bar = (
    <SearchBar
      ref={search}
      text={query}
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
          <FilterSheet open={folded} onOpen={setFolded} changed={changed} title={t('筛选', 'Filters')} done={t(`看 ${listed.length} 家`, `Show ${count(listed.length, 'place')}`)}>
            {view === 'recent' ? chips : own('rest')}
            {conditions && <div className="space-y-3">{conditions}</div>}
            <div className="flex items-center justify-between border-t border-line pt-3 text-[13px]">
              {t('图例和数据说明', 'Legend and data notes')}<span className="-mr-2 flex"><DataNotes counties={counties} states={recent} days={window} /></span>
            </div>
          </FilterSheet>
        </div>
        {view === 'mine' && own('action')}
        {listing && status}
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
            <DataNotes counties={counties} states={recent} days={window} />
            <IconButton id="list-shut" label={t('收起列表', 'Collapse list')} onClick={(e) => foldList(true, e.detail === 0)}><IconLayoutSidebarLeftCollapse size={20} /></IconButton>
          </span>
        </header>
        {meta?.demo && <p className="rounded-lg bg-sunken px-3 py-2 text-[13px]">{t('演示模式：店名和检查结果都是虚构的。', 'Demo mode: all names and results are made up.')}</p>}
        {views}
      </div>
      <div className="scroller max-h-[50%] shrink-0 space-y-3 px-4 pb-3">
        {view === 'recent' ? chips : own()}
      </div>
      {listing && (
        <div className="space-y-2 px-4 pb-3">
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1">{status}</div>
            {view === 'recent' && <Filters changed={changed}>{conditions}</Filters>}
          </div>
        </div>
      )}
      {rows}
    </>
  );
  const detail = current && <Detail key={current.key} place={current} county={counties.find((c) => c.id === current.county)} estimates={estimates} sheet={phone} onClose={close} onChoose={(id) => mine.choose(current.key, id)} />;

  return (
    <main className="relative h-full overflow-hidden" style={{ '--map-right': !phone && current ? `${detailWidth + 12}px` : '0px', '--map-bottom': phone ? `${Math.min(snapHeight(snap), snapHeight('half'))}px` : '0px' } as React.CSSProperties}>
      <MapBoundary>
        <Suspense>
          <MapCanvas places={onMap} selected={selected} hovered={hovered} carded={carded} phone={phone} theme={theme} language={lang} padding={padding} zips={zips} picked={picked} picking={picking} near={around} fitKey={fitKey} onMoved={() => { refit.current = false; }} onZip={toggleZip} onOpen={select} onSelect={phone ? tapPin : select} onBounds={setBounds} onBaseMapFailed={() => toast(t('底图没有加载出来，店的位置仍然准确。', 'The base map did not load. Place locations are still accurate.'))} onLocateFailed={() => toast(t('拿不到你的位置，请在浏览器里允许这个页面使用位置。', 'Your location is not available. Allow this page to use it in your browser.'))} />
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
          <Panel side="left" label={t('列表', 'List')} limit={LIST} size={listSize} onSize={setListSize} className={clsx('list-panel', listShut && 'shut')}>{panel}</Panel>
          {listShut && (
            <div className="fade absolute top-3 left-3 z-10"><div className="glass rounded-xl">
              <button id="list-open" type="button" aria-label={listing ? t(`展开列表，${listed.length} 家`, `Show list, ${count(listed.length, 'place')}`) : t('展开列表', 'Show list')} title={t('展开列表', 'Show list')} className="float-button flex h-10 items-center gap-2 px-3 font-semibold" onClick={(e) => foldList(false, e.detail === 0)}>
                <IconLayoutSidebarLeftExpand size={20} />{listing ? t(`${listed.length} 家`, count(listed.length, 'place')) : t('列表', 'List')}
              </button>
            </div></div>
          )}
          {detail && <Panel ref={detailBox} side="right" label={t('明细', 'Details')} limit={DETAIL} size={detailSize} onSize={setDetailSize} className="enter">{detail}</Panel>}
        </>
      )}
      {barOn && !picking && (
        <div className="pointer-events-none absolute top-1 z-30 flex justify-center px-2 md:top-3 md:px-3" style={{ left: phone ? 0 : listRoom, right: phone ? 0 : (current ? detailWidth + 12 : 0) + 50 }}>
          <div className="fade pointer-events-auto w-full max-w-[520px]">{bar}</div>
        </div>
      )}
      {!picking && (
        // 手机上抽屉拉满时，上面只露出 56px：两个按钮横排；开着搜索栏时放不下，先收起
        <div className={clsx('float-spot', barOn && 'under-bar', barOn && phone && snap === 'full' && 'hidden')}>
          <div className={clsx('glass divide-ink/15 rounded-xl', phone && snap === 'full' ? 'flex divide-x' : 'divide-y')}>
            {!barOn && <button type="button" aria-label={t('显示搜索栏', 'Show search bar')} title={t('搜索（/）', 'Search (/)')} className="float-button flex size-10 items-center justify-center" onClick={showBar}><IconSearch size={20} /></button>}
            <Settings language={chosenLang} onLanguage={chooseLang} miles={miles} onMiles={changeMiles} theme={chosen} onTheme={setChosen} barFirst={barFirst} onBarFirst={setBarFirst} estimates={estimates} onEstimates={setEstimates} />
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
      <Toaster theme={theme} position="top-center" offset={{ top: barOn ? 76 : 24 }} mobileOffset={{ top: barOn ? 64 : 16 }} />
    </main>
  );
}
