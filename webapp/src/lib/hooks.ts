import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { getNames, getRecent, HOSTED, lookupPlace } from './api';
import { needsLookup } from './places';
import { toResult, unnamed, type Stay } from './timeline';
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
  /** 刚导入的停留和查到的店名，只在内存里 */
  const stays = useRef<Stay[]>([]);
  const names = useRef(new Map<string, PlaceName>());
  const [naming, setNaming] = useState<{ done: number; total: number } | null>(null);
  const namingRun = useRef<AbortController | null>(null);

  const stopNaming = useCallback(() => {
    namingRun.current?.abort();
    setNaming(null);
  }, []);

  const stop = useCallback(() => {
    run.current?.abort();
    setProgress(null);
  }, []);

  const show = useCallback((r: ImportResult) => {
    stop();
    stopNaming();
    setImported(r);
  }, [stop, stopNaming]);

  /** 分批问 Google，查到一批就先列出一批。返回没查完的原因；中途停下或重新导入返回 null */
  const nameAll = useCallback(async (): Promise<string | null> => {
    namingRun.current?.abort();
    namingRun.current = new AbortController();
    const { signal } = namingRun.current;
    const todo = unnamed(stays.current, names.current);
    let errors = 0;
    try {
      for (let done = 0; done < todo.length; done += NAME_BATCH) {
        setNaming({ done, total: todo.length });
        const r = await getNames(todo.slice(done, done + NAME_BATCH), true, signal);
        if (signal.aborted) return null;
        for (const [key, info] of Object.entries(r.names)) names.current.set(key, info);
        setImported(toResult(stays.current, names.current));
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
  }, []);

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
      setResults((old) => new Map([...old, ...batch]));
      setProgress({ done, total });
    };
    const timer = setInterval(flush, 250);
    const worker = async () => {
      for (let p = todo.shift(); p && !signal.aborted; p = todo.shift()) {
        const r = await lookupPlace(p, '', signal).catch((): Lookup => ({ status: 'error' }));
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

  const choose = useCallback(async (key: string, id: string) => {
    const p = imported?.places.find((x) => x.key === key);
    if (!p) return;
    const r = await lookupPlace(p, id);
    setResults((old) => new Map(old).set(key, r));
  }, [imported]);

  return { stays, names, naming, nameAll, stopNaming, imported, results, progress, show, stop, lookupAll, choose };
}
