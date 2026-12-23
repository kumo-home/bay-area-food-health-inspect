import { IconMoon, IconSearch, IconSun, IconX } from '@tabler/icons-react';
import clsx from 'clsx';
import { Component, lazy, type ReactNode, Suspense, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { toast, Toaster } from 'sonner';
import { AllTimeNote, CountyChips, countyStatus, DataNotes } from './components/Counties';
import { Detail } from './components/Detail';
import { FilterSheet } from './components/FilterSheet';
import { Filters } from './components/Filters';
import { Mine } from './components/Mine';
import { ZipPicker, zipText } from './components/ZipPicker';
import { DETAIL, fitWidth, LIST, Panel, type Size } from './components/Panel';
import { PlaceList } from './components/PlaceList';
import { Sheet, type Snap, snapHeight } from './components/Sheet';
import { Button, Count, IconButton, Segmented, Switch } from './components/ui';
import { getMeta } from './lib/api';
import { useMedia, useMine, useRecent, useStored, useWindowSize } from './lib/hooks';
import { mergeHistory, recentPlaces, visitedPlaces } from './lib/places';
import { searchPlaces } from './lib/search';
import type { County, Meta, RecentState } from './lib/types';
import { readUrl, useUrl } from './lib/url';
import { filterByZip, loadZips, type Zips } from './lib/zips';
import type { Bounds } from './map/engine';
import { fetchStyle, type Theme } from './map/style';

const MapCanvas = lazy(() => import('./components/MapCanvas'));
const NONE: County[] = [];
type View = 'recent' | 'mine';

/** 浏览器不支持 WebGL 时地图出错，列表和明细仍然能用 */
class MapBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed ? <p className="absolute top-1/2 right-0 left-0 px-6 text-center text-muted md:left-[420px]">地图打不开，可能是浏览器关掉了 WebGL。列表和检查记录仍然能用。</p> : this.props.children;
  }
}

export function App() {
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
  const [zips, setZips] = useState<Zips | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [picking, setPicking] = useState(false);
  const [fitKey, setFitKey] = useState(0);
  const [folded, setFolded] = useState(false);
  const [searching, setSearching] = useState(false);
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
  const listWidth = fitWidth(listSize.w, LIST);
  const detailWidth = fitWidth(detailSize.w, DETAIL);

  const loadMeta = useCallback(() => {
    getMeta().then(setMeta, (e: Error) => toast.error(e.message, { duration: Infinity, action: { label: '重试', onClick: loadMeta } }));
  }, []);
  useEffect(loadMeta, [loadMeta]);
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
    if (view === 'mine') return visitedPlaces(mine.imported?.places ?? [], mine.results, problemsOnly);
    const ready = (s: RecentState | undefined) => (s?.phase === 'ready' ? s.data : null);
    const items = counties.flatMap((c) => (window === null ? mergeHistory(ready(latest.state[c.id]), ready(history.state[c.id])) : ready(latest.state[c.id])?.items ?? []));
    return recentPlaces(items, { days: window, closureOnly, hidePassed });
  }, [view, mine.imported, mine.results, problemsOnly, counties, latest.state, history.state, window, closureOnly, hidePassed]);
  const all = useMemo(() => (zips && picked.length ? filterByZip(matched, picked, zips) : matched), [matched, picked, zips]);
  const counts = useMemo(() => {
    const n: Record<string, number> = {};
    for (const p of all) n[p.county] = (n[p.county] ?? 0) + 1;
    return n;
  }, [all]);
  const text = useDeferredValue(query);
  const { places: onMap, near } = useMemo(() => searchPlaces(view === 'recent' && county ? all.filter((p) => p.county === county) : all, text), [all, view, county, text]);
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
    if (key) setSnap((s) => (s === 'peek' ? 'half' : s));
  }, []);
  useUrl(view === 'recent', county, selected, select);
  const close = useCallback(() => {
    const key = selected;
    const box = detailBox.current;
    const done = () => setSelected((now) => (now === key ? null : now));
    if (box && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const fade = box.animate([{}, { opacity: 0, transform: 'translateX(12px)' }], { duration: 120, easing: 'ease-in', fill: 'forwards' });
      // 淡出时又点了另一家，面板会留着，要把样式还原
      fade.onfinish = () => { done(); requestAnimationFrame(() => fade.cancel()); };
    } else done();
    // 焦点回到列表里原来那一行
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-place="${CSS.escape(key ?? '')}"]`)?.focus({ preventScroll: true }));
  }, [select, selected]);
  const switchView = (v: View) => {
    setView(v);
    select(null);
    setQuery('');
    setSearching(false);
    if (inMap) setFitKey((k) => k + 1); // 平时由下面的条件变化触发
  };
  const needZips = useCallback(() => {
    loadZips().then(setZips, () => toast.error('邮编边界没有加载出来，请检查网络后再试。'));
  }, []);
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
  const toggleZip = (code: string) => setPicked((old) => (old.includes(code) ? old.filter((z) => z !== code) : [...old, code]));
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      const typing = (e.target as HTMLElement).matches('input, textarea');
      if (e.key === '/' && !typing) {
        e.preventDefault();
        search.current?.focus();
      } else if (e.key === 'Escape' && picking) stopPicking();
      else if (e.key === 'Escape' && selected) close();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [close, selected, picking, stopPicking]);

  const padding = useMemo(() => (phone
    ? { top: 40, right: 30, left: 30, bottom: Math.min(snapHeight(snap), snapHeight('half')) + 20 }
    : { top: 50, bottom: 50, left: listWidth + 50, right: current ? detailWidth + 50 : 60 }), [phone, snap, current, listWidth, detailWidth]);

  // ---------- 面板 ----------
  const countyName = county && counties.find((c) => c.id === county)?.name.replace(/ County$/, '');
  const active = [phone && view === 'recent' && countyName, view === 'recent' && (days === 'all' ? '不限时间' : `最近 ${days} 天`), view === 'recent' && closureOnly && '只看关停', view === 'recent' && hidePassed && '不含已通过的', picked.length > 0 && zipText(picked), inMap && '地图范围内'].filter(Boolean);
  const loading = view === 'recent' && (!meta || counties.some((c) => c.recent && (recent[c.id]?.phase ?? 'loading') === 'loading'));

  // ---------- 条件变了，地图缩放到剩下的店 ----------
  const filters = JSON.stringify([view, view === 'recent' ? [days, closureOnly, hidePassed, county] : problemsOnly, picked, text.trim()]);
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
  const empty = loading ? '正在查询各县官方数据…'
    : view === 'mine' && !mine.imported ? '导入后，这里会列出你去过的店。'
      : view === 'mine' && !mine.imported?.places.length && mine.imported?.unresolved ? '查到店名后，这里会列出其中的餐厅。'
      : query || inMap || picked.length ? '没有符合条件的店，试试放宽搜索、邮编或地图范围。'
      : view === 'mine' ? '没有符合条件的店。'
      : stopped?.more || '这段时间没有列出黄牌或红牌。有的县数据停更，请看图例旁的数据说明。';

  const outdated = view === 'recent' && Object.values(recent).some((s) => s.phase === 'error' && s.outdated);
  const views = <Segmented small={phone} label="视图" value={view} onChange={switchView} options={[['recent', '近期问题'], ['mine', '我去过的']]} />;
  const chips = <CountyChips counties={counties} states={recent} counts={counts} days={window} value={county} onChange={setCounty} onRetry={retry} />;
  const conditions = (
    <>
      {view === 'recent' && (
        <>
          <Segmented small label="时间范围" value={days} onChange={setDays} options={[['7', '7 天'], ['30', '30 天'], ['90', '90 天'], ['all', '不限']]} />
          {days === 'all' && <AllTimeNote counties={counties} states={history.state} />}
          <Switch checked={closureOnly} onChange={setClosureOnly}>只看关停</Switch>
          <Switch checked={hidePassed} onChange={setHidePassed}>隐藏之后已通过的</Switch>
        </>
      )}
      <ZipPicker zips={zips} picked={picked} onOpen={needZips} onChange={setPicked} onPick={startPicking} />
      <Switch checked={inMap} onChange={setInMap}>只看地图范围内</Switch>
    </>
  );
  const changed = [inMap, picked.length > 0, ...(view === 'recent' ? [days !== 'all', closureOnly, hidePassed, phone && !!county] : [phone && problemsOnly])].filter(Boolean).length;
  const status = (
    <p className={clsx('tnum text-[13px] text-muted', phone && 'truncate')} role="status">
      {near ? '没有完全匹配，拼写相近的有 ' : ''}<Count value={listed.length} still={!!query} /> 家{active.length > 0 && `，${active.join('，')}`}{loading && '，还在查询…'}
      {outdated && <b className="block font-semibold whitespace-normal text-alarm">server.py 还是旧版，这里只有最近 90 天。请在电脑上重启它，再刷新。</b>}
    </p>
  );
  const box = (
    <div className="relative flex-1">
      <IconSearch size={16} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
      <input
        ref={search}
        value={query}
        autoFocus={phone}
        onFocus={() => phone && setSnap('full')}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); setQuery(''); e.currentTarget.blur(); } }}
        placeholder="搜店名或地址"
        aria-label="搜店名或地址"
        className="h-10 w-full rounded-xl border border-line bg-surface pr-10 pl-9 placeholder:text-muted max-md:text-base"
      />
      {query ? <IconButton label="清除搜索" className="absolute top-0.5 right-0.5" onClick={() => setQuery('')}><IconX size={16} /></IconButton>
        : <kbd className="absolute top-1/2 right-3 -translate-y-1/2 rounded border border-line px-1 font-sans text-xs text-muted max-md:hidden">/</kbd>}
    </div>
  );
  const own = (part?: 'action' | 'rest') => meta && <Mine meta={meta} mine={mine} part={part} problemsOnly={problemsOnly} onProblemsOnly={setProblemsOnly} onImported={() => { setFolded(false); setFitKey((k) => k + 1); }} />;
  const themeName = theme === 'dark' ? '切换到浅色' : '切换到深色';
  const flipTheme = () => setChosen(theme === 'dark' ? 'light' : 'dark');
  const rows = <PlaceList places={listed} query={text} near={near} selected={selected} empty={empty} onSelect={select} onHover={setHovered} />;

  // 手机上抽屉只有半屏：一行切换和按钮，一行说明，其余都留给列表
  const pocket = (
    <>
      <h1 className="sr-only">湾区餐厅卫生检查</h1>
      <div className="space-y-2 px-4 pb-2">
        {searching ? (
          <div className="flex items-center gap-2 pt-1">
            {box}
            <button type="button" className="h-10 shrink-0 px-2 font-semibold" onClick={() => { setQuery(''); setSearching(false); setSnap('half'); }}>取消</button>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            {views}
            <span className="flex-1" />
            <button type="button" aria-label="搜索" className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-sunken" onClick={() => setSearching(true)}><IconSearch size={20} /></button>
            <FilterSheet open={folded} onOpen={setFolded} changed={changed} title="筛选和设置" done={`看 ${listed.length} 家`}>
              {view === 'recent' ? chips : own('rest')}
              <div className="space-y-3">{conditions}</div>
              <div className="flex items-center justify-between border-t border-line pt-3">
                <Switch checked={theme === 'dark'} onChange={flipTheme}>深色</Switch>
                <span className="flex items-center text-[13px]">图例和数据说明<DataNotes counties={counties} states={recent} days={window} /></span>
              </div>
            </FilterSheet>
          </div>
        )}
        {view === 'mine' && own('action')}
        {(view === 'recent' || mine.imported) && status}
      </div>
      {rows}
    </>
  );
  const panel = (
    <>
      <div className="space-y-3 px-4 pt-4 pb-3">
        <header className="flex items-center">
          <h1 className="flex-1 truncate text-base font-bold">湾区餐厅卫生检查</h1>
          <DataNotes counties={counties} states={recent} days={window} />
          <IconButton label={themeName} className="-mr-2" onClick={flipTheme}>{theme === 'dark' ? <IconSun size={20} /> : <IconMoon size={20} />}</IconButton>
        </header>
        {meta?.demo && <p className="rounded-lg bg-sunken px-3 py-2 text-[13px]">演示模式：店名和检查结果都是虚构的。</p>}
        {views}
      </div>
      <div className="scroller max-h-[50%] shrink-0 space-y-3 px-4 pb-3">
        {view === 'recent' ? chips : own()}
      </div>
      {(view === 'recent' || mine.imported) && (
        <div className="space-y-2 px-4 pb-3">
          <div className="flex gap-2">
            {box}
            <Filters changed={changed}>{conditions}</Filters>
          </div>
          {status}
        </div>
      )}
      {rows}
    </>
  );
  const detail = current && <Detail key={current.key} place={current} county={counties.find((c) => c.id === current.county)} sheet={phone} onClose={close} onChoose={(id) => mine.choose(current.key, id)} />;

  return (
    <main className="relative h-full overflow-hidden" style={{ '--map-right': !phone && current ? `${detailWidth + 12}px` : '0px', '--map-bottom': phone ? `${Math.min(snapHeight(snap), snapHeight('half'))}px` : '0px' } as React.CSSProperties}>
      <MapBoundary>
        <Suspense>
          <MapCanvas places={onMap} selected={selected} hovered={hovered} theme={theme} padding={padding} zips={zips} picked={picked} picking={picking} fitKey={fitKey} onMoved={() => { refit.current = false; }} onZip={toggleZip} onSelect={select} onBounds={setBounds} onBaseMapFailed={() => toast('底图没有加载出来，店的位置仍然准确。')} onLocateFailed={() => toast('拿不到你的位置，请在浏览器里允许这个页面使用位置。')} />
        </Suspense>
      </MapBoundary>
      {phone ? (
        <Sheet snap={snap} onSnap={setSnap}>
          {/* 列表留着不卸载，返回时滚动位置还在 */}
          <div className={detail ? 'hidden' : 'flex min-h-0 flex-1 flex-col overflow-y-auto'}>{pocket}</div>
          {detail}
        </Sheet>
      ) : (
        <>
          <Panel side="left" label="列表" limit={LIST} size={listSize} onSize={setListSize}>{panel}</Panel>
          {detail && <Panel ref={detailBox} side="right" label="明细" limit={DETAIL} size={detailSize} onSize={setDetailSize} className="enter">{detail}</Panel>}
        </>
      )}
      {picking && (
        <div className="pointer-events-none absolute top-3 z-30 flex justify-center px-3" style={{ left: phone ? 0 : listWidth + 12, right: 0 }}>
          <div className="floating pointer-events-auto flex items-center gap-3 rounded-2xl py-2 pr-2 pl-4" role="status">
            <p>{!zips ? '正在加载边界…' : picked.length ? `已选${picked.length > 2 ? ' ' : ''}${zipText(picked)}` : '点地图上的区域选邮编，可以选几个'}</p>
            <Button primary onClick={stopPicking}>完成</Button>
          </div>
        </div>
      )}
      <Toaster theme={theme} position="top-center" />
    </main>
  );
}
