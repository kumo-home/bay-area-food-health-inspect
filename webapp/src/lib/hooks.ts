import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { getNames, getRecent, HOSTED, lookupPlace } from './api';
import { askNames } from './google';
import { needsLookup } from './places';
import { type Choices, type Chosen, readChoices, shopKey, withChoices } from './match';
import { unnamed, type Stay } from './timeline';
import type { County, ImportResult, Lookup, PlaceName, RecentResponse, RecentState, VisitedPlace } from './types';
import { browserLang, type Lang, setLang, t } from './lang';
import { serverText } from './server-text';

export function useStored<T>(key: string, initial: T): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? initial : (JSON.parse(raw) as T);
    } catch {
      return initial;
    }
  });
  const set = useCallback((v: T) => {
    setValue(v);
    try {
      localStorage.setItem(key, JSON.stringify(v));
    } catch { /* 隐私模式下存不了也不影响使用 */ }
  }, [key]);
  return [value, set];
}

/** App 最先调用，之后这次渲染里的 t() 都用新语言。chosen 为 null 时跟随浏览器 */
export function useLang(): { lang: Lang; chosen: Lang | null; choose(l: Lang | null): void } {
  const [chosen, choose] = useStored<Lang | null>('lang', null);
  const l = chosen ?? browserLang(navigator.languages);
  setLang(l);
  return { lang: l, chosen, choose };
}

export function useMedia(query: string): boolean {
  const [on, setOn] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const m = matchMedia(query);
    const update = () => setOn(m.matches);
    update();
    m.addEventListener('change', update);
    return () => m.removeEventListener('change', update);
  }, [query]);
  return on;
}

/** 窗口大小变了就重新渲染 */
export function useWindowSize(): void {
  useSyncExternalStore((changed) => {
    addEventListener('resize', changed);
    return () => removeEventListener('resize', changed);
  }, () => `${innerWidth}x${innerHeight}`);
}

const HOUR = 60 * 60 * 1000;
/** 名单多久算过期，和服务器快照的有效期一致（server.py、cloud.py） */
const listLife = (all: boolean) => (all ? (HOSTED ? 6 : 24) : 1) * HOUR;
/** CDN 会先给过期的名单，里面的 stale 是存进去那一刻的，所以按保存时间再判断一次 */
export const isStale = (r: Pick<RecentResponse, 'stale' | 'saved_at'>, all: boolean, now = Date.now()) => r.stale || (HOSTED && r.saved_at !== null && now - r.saved_at * 1000 > listLife(all));

/** 每个县各自加载：先拿快照马上显示，过期的再在后台换成新的。all：全部历史，用到时才取。
 *  页面开着放很久再切回来时，在后台重取，旧名单先留着 */
export function useRecent(counties: County[], all = false) {
  /** 每个县最近一次开始加载的时间 */
  const started = useRef(new Map<string, number>());
  const [state, setState] = useState<Record<string, RecentState>>({});
  const load = useCallback(async (id: string, quiet = false) => {
    const at = Date.now();
    started.current.set(id, at);
    // 又开始了新的一次，旧的结果就不要了
    const put = (s: RecentState) => { if (started.current.get(id) === at) setState((old) => ({ ...old, [id]: s })); };
    if (!quiet) put({ phase: 'loading' });
    let shown = quiet;
    try {
      const first = await getRecent(id, false, all);
      // 旧版服务不认识 all，会把最近 90 天当成全部返回
      if (all && !first.all) return put({ phase: 'error', outdated: true });
      if (first.status !== 'ok') {
        if (quiet) throw new Error(first.status);
        return put({ phase: 'error' });
      }
      const stale = isStale(first, all);
      put({ phase: 'ready', refreshing: stale, data: first });
      shown = true;
      if (stale) put({ phase: 'ready', refreshing: false, data: await getRecent(id, true, all) });
    } catch {
      if (!shown) put({ phase: 'error' });
      else if (started.current.get(id) === at) setState((old) => {
        const s = old[id];
        return s?.phase === 'ready' ? { ...old, [id]: { phase: 'ready', refreshing: false, data: { ...s.data, refresh_failed: true } } } : old;
      });
    }
  }, [all]);
  useEffect(() => {
    for (const c of counties) {
      if (!c.recent || started.current.has(c.id)) continue;
      void load(c.id);
    }
    const back = () => {
      if (document.visibilityState !== 'visible') return;
      const old = Date.now() - listLife(all);
      for (const c of counties) if ((started.current.get(c.id) ?? Infinity) < old) void load(c.id, true);
    };
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, [counties, load, all]);
  const retry = useCallback((id: string) => void load(id), [load]);
  return { state, retry };
}

/** 一次查几个店名。分批才有进度，中途断了也不用从头来 */
const NAME_BATCH = 25;

export function useMine() {
  const [imported, setImported] = useState<ImportResult | null>(null);
  const [results, setResults] = useState<ReadonlyMap<string, Lookup>>(new Map());
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const run = useRef<AbortController | null>(null);
  /** 正在单独查的店 */
  const [asking, setAsking] = useState<ReadonlySet<string>>(new Set());
  /** 刚导入的停留和查到的店名，只在内存里 */
  const stays = useRef<Stay[]>([]);
  const names = useRef(new Map<string, PlaceName>());
  const outside = useRef(0);
  const [naming, setNaming] = useState<{ done: number; total: number } | null>(null);
  const namingRun = useRef<AbortController | null>(null);
  /** 用户选的店，记在这个浏览器里，下次导入接着用 */
  const [stored, save] = useStored<unknown>('matches', null);
  const choices = useMemo(() => readChoices(stored), [stored]);
  const latest = useRef(choices);
  latest.current = choices;

  /** 停留、店名或选择变了，重新拼出去过的店 */
  const rebuild = useCallback(() => setImported(withChoices(stays.current, names.current, latest.current)), []);
  const setChoices = useCallback((next: Choices) => {
    latest.current = next;
    save(Object.keys(next).length ? next : null);
    if (stays.current.length) rebuild();
  }, [save, rebuild]);
  /** 现在有几家去过的店。刚查完时 imported 还没更新，所以另外算 */
  const found = () => withChoices(stays.current, names.current, latest.current).places.length;
  /** 空的是“不是餐厅”，null 是改回还没确认 */
  const decide = useCallback((id: string, shops: Chosen[] | null) => {
    const { [id]: _, ...rest } = latest.current;
    setChoices(shops ? { ...rest, [id]: shops } : rest);
  }, [setChoices]);
  /** 一次记下好几个，已经选过或忽略的不动 */
  const decideAll = useCallback((more: Choices) => setChoices({ ...more, ...latest.current }), [setChoices]);
  const forget = useCallback(() => setChoices({}), [setChoices]);

  const stopNaming = useCallback(() => {
    namingRun.current?.abort();
    setNaming(null);
  }, []);

  const stop = useCallback(() => {
    run.current?.abort();
    setProgress(null);
  }, []);

  /** 导入了一份时间线，或几个收藏列表。away：收藏里不在湾区的有几个 */
  const take = useCallback((found: Stay[], away = 0) => {
    stop();
    stopNaming();
    stays.current = found;
    outside.current = away;
    rebuild();
  }, [stop, stopNaming, rebuild]);
  /** 服务器整理好的餐厅表，已经有店名 */
  const show = useCallback((r: ImportResult) => {
    stop();
    stopNaming();
    stays.current = [];
    setImported(r);
  }, [stop, stopNaming]);

  /** 分批问 Google，查到一批就先列出一批。key：访客自己填的，浏览器直接问；没有就用本机 .env 里的。返回没查完的原因；中途停下或重新导入返回 null */
  const nameAll = useCallback(async (key = ''): Promise<string | null> => {
    namingRun.current?.abort();
    namingRun.current = new AbortController();
    const { signal } = namingRun.current;
    const todo = unnamed(stays.current.filter((s) => !latest.current[s.id]), names.current);
    let errors = 0;
    try {
      for (let done = 0; done < todo.length; done += NAME_BATCH) {
        setNaming({ done, total: todo.length });
        const batch = todo.slice(done, done + NAME_BATCH);
        const r = key ? await askNames(batch, key, signal) : await getNames(batch, true, signal);
        if (signal.aborted) return null;
        for (const [key, info] of Object.entries(r.names)) names.current.set(key, info);
        rebuild();
        if (r.note) return serverText(r.note);
        errors += r.errors;
        if (errors >= 3) break;
      }
    } catch (error) {
      if (signal.aborted) return null;
      throw error;
    } finally {
      if (!signal.aborted) setNaming(null);
    }
    return errors ? t('Google 返回了错误，有些地点没有查到，可以再试一次。', 'Google returned errors, so some places were not found. You can try again.') : '';
  }, [rebuild]);

  const lookupAll = useCallback(async (places: VisitedPlace[]) => {
    run.current?.abort();
    run.current = new AbortController();
    const { signal } = run.current;
    const todo = places.filter((p) => needsLookup(results.get(p.key)));
    const total = todo.length;
    let done = 0;
    let pending = new Map<string, Lookup>();
    setProgress({ done, total });
    // 结果攒一小会儿再一起画，列表和地图不会一家一家地闪
    const flush = () => {
      if (signal.aborted || !pending.size) return;
      const batch = pending;
      pending = new Map();
      // 这期间单独查到的不要被盖掉
      setResults((old) => new Map([...old, ...[...batch].filter(([key]) => needsLookup(old.get(key)))]));
      setProgress({ done, total });
    };
    const timer = setInterval(flush, 250);
    const worker = async () => {
      for (let p = todo.shift(); p && !signal.aborted; p = todo.shift()) {
        const r = await lookupPlace(p, { id: p.id, signal }).catch((): Lookup => ({ status: 'error' }));
        if (signal.aborted) return;
        pending.set(p.key, r);
        done++;
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    clearInterval(timer);
    flush();
    if (!signal.aborted) setProgress(null);
  }, [results]);

  /** 在明细里单独查一家 */
  const lookupOne = useCallback(async (key: string) => {
    const p = imported?.places.find((x) => x.key === key);
    if (!p) return;
    const mark = (on: boolean) => setAsking((old) => { const next = new Set(old); if (on) next.add(key); else next.delete(key); return next; });
    mark(true);
    try {
      const r = await lookupPlace(p, { id: p.id, one: true });
      setResults((old) => new Map(old).set(key, r));
    } finally {
      mark(false);
    }
  }, [imported]);

  const choose = useCallback(async (key: string, id: string) => {
    const p = imported?.places.find((x) => x.key === key);
    if (!p) return;
    const r = await lookupPlace(p, { id, one: true });
    // 地图数据里的店，记住选定的是哪条登记，下次不用再选
    const held = Object.entries(latest.current).filter(([, shops]) => shops.some((s) => !s.id && shopKey(s) === key));
    if (held.length) setChoices({ ...latest.current, ...Object.fromEntries(held.map(([place, shops]) => [place, shops.map((s) => (shopKey(s) === key ? { ...s, reg: id } : s))])) });
    setResults((old) => new Map(old).set(key, r));
  }, [imported, setChoices]);

  /** 导入的是收藏列表，不是时间线。没有去过几次、什么时候去的 */
  const saved = stays.current.some((s) => s.saved !== undefined);
  return { stays, saved, away: outside.current, names, choices, decide, decideAll, forget, restore: setChoices, found, take, naming, nameAll, stopNaming, imported, results, progress, show, stop, lookupAll, lookupOne, asking, choose };
}
