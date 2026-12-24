import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { getNames, getRecent, lookupPlace } from './api';
import { needsLookup } from './places';
import { toResult, unnamed, type Stay } from './timeline';
import type { County, ImportResult, Lookup, PlaceName, RecentState, VisitedPlace } from './types';
import { t } from './lang';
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

/** 每个县各自加载：先拿快照马上显示，过期的再在后台换成新的。all：全部历史，用到时才取 */
export function useRecent(counties: County[], all = false) {
  const started = useRef(new Set<string>());
  const [state, setState] = useState<Record<string, RecentState>>({});
  const load = useCallback(async (id: string) => {
    const put = (s: RecentState) => setState((old) => ({ ...old, [id]: s }));
    put({ phase: 'loading' });
    let shown = false;
    try {
      const first = await getRecent(id, false, all);
      // 旧版服务不认识 all，会把最近 90 天当成全部返回
      if (all && !first.all) return put({ phase: 'error', outdated: true });
      if (first.status !== 'ok') return put({ phase: 'error' });
      put({ phase: 'ready', refreshing: first.stale, data: first });
      shown = true;
      if (first.stale) put({ phase: 'ready', refreshing: false, data: await getRecent(id, true, all) });
    } catch {
      if (!shown) put({ phase: 'error' });
      else setState((old) => {
        const s = old[id];
        return s?.phase === 'ready' ? { ...old, [id]: { phase: 'ready', refreshing: false, data: { ...s.data, refresh_failed: true } } } : old;
      });
    }
  }, [all]);
  useEffect(() => {
    for (const c of counties) {
      if (!c.recent || started.current.has(c.id)) continue;
      started.current.add(c.id);
      void load(c.id);
    }
  }, [counties, load]);
  return { state, retry: load };
}

/** 一次查几个店名。分批才有进度，中途断了也不用从头来 */
const NAME_BATCH = 25;

export function useMine() {
  const [imported, setImported] = useState<ImportResult | null>(null);
  const [results, setResults] = useState<ReadonlyMap<string, Lookup>>(new Map());
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const run = useRef(0);
  /** 刚导入的停留和查到的店名，只在内存里 */
  const stays = useRef<Stay[]>([]);
  const names = useRef(new Map<string, PlaceName>());
  const [naming, setNaming] = useState<{ done: number; total: number } | null>(null);
  const namingRun = useRef(0);

  const stopNaming = useCallback(() => {
    namingRun.current++;
    setNaming(null);
  }, []);

  const stop = useCallback(() => {
    run.current++;
    setProgress(null);
  }, []);

  const show = useCallback((r: ImportResult) => {
    stop();
    stopNaming();
    setImported(r);
  }, [stop, stopNaming]);

  /** 分批问 Google，查到一批就先列出一批。返回没查完的原因；中途停下或重新导入返回 null */
  const nameAll = useCallback(async (): Promise<string | null> => {
    const id = ++namingRun.current;
    const todo = unnamed(stays.current, names.current);
    let errors = 0;
    try {
      for (let done = 0; done < todo.length; done += NAME_BATCH) {
        setNaming({ done, total: todo.length });
        const r = await getNames(todo.slice(done, done + NAME_BATCH), true);
        for (const [key, info] of Object.entries(r.names)) names.current.set(key, info);
        if (namingRun.current !== id) return null;
        setImported(toResult(stays.current, names.current));
        if (r.note) return serverText(r.note);
        errors += r.errors;
        if (errors >= 3) break;
      }
    } finally {
      if (namingRun.current === id) setNaming(null);
    }
    return errors ? t('Google 返回了错误，有些地点没有查到，可以再试一次。', 'Google returned errors, so some places were not found. You can try again.') : '';
  }, []);

  const lookupAll = useCallback(async (places: VisitedPlace[]) => {
    const id = ++run.current;
    const todo = places.filter((p) => needsLookup(results.get(p.key)));
    const total = todo.length;
    let done = 0;
    let pending = new Map<string, Lookup>();
    setProgress({ done, total });
    // 结果攒一小会儿再一起画，列表和地图不会一家一家地闪
    const flush = () => {
      if (!pending.size) return;
      const batch = pending;
      pending = new Map();
      setResults((old) => new Map([...old, ...batch]));
      if (run.current === id) setProgress({ done, total });
    };
    const timer = setInterval(flush, 250);
    const worker = async () => {
      for (let p = todo.shift(); p && run.current === id; p = todo.shift()) {
        const r = await lookupPlace(p).catch((): Lookup => ({ status: 'error' }));
        pending.set(p.key, r);
        done++;
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    clearInterval(timer);
    flush();
    if (run.current === id) setProgress(null);
  }, [results]);

  const choose = useCallback(async (key: string, id: string) => {
    const p = imported?.places.find((x) => x.key === key);
    if (!p) return;
    const r = await lookupPlace(p, id);
    setResults((old) => new Map(old).set(key, r));
  }, [imported]);

  return { stays, names, naming, nameAll, stopNaming, imported, results, progress, show, stop, lookupAll, choose };
}
