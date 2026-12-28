import * as region from '#region';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { getNames, getRecent, HOSTED, lookupPlace } from './api';
import { askNames } from './google';
import { needsLookup } from './places';
import { type Choices, type Chosen, readChoices, shopKey, withChoices } from './match';
import { unnamed, type Stay } from './timeline';
import type { County, ImportResult, Lookup, PlaceName, RecentResponse, RecentState, VisitedPlace } from './types';
import { browserLang, type Lang, setLang, t } from './lang';
import { serverText } from './server-text';

/** Settings are shared by all regions; shops belong to one. */
export const ownKey = (key: string) => region.storage + key;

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
    } catch { /* Can't save in private mode, but usage is unaffected. */ }
  }, [key]);
  return [value, set];
}

/** App calls first, then all t() calls in this render use the new language. If chosen is null, follow
 * browser language. */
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

/** Resize window → re-render */
export function useWindowSize(): void {
  useSyncExternalStore((changed) => {
    addEventListener('resize', changed);
    return () => removeEventListener('resize', changed);
  }, () => `${innerWidth}x${innerHeight}`);
}

const HOUR = 60 * 60 * 1000;
/** List expiry matches server snapshot validity (server.py, cloud.py) */
const listLife = (all: boolean) => (all ? (HOSTED ? 6 : 24) : 1) * HOUR;
/** CDN sends expired lists first; 'stale' is when it's stored, so verify again by save time */
export const isStale = (r: Pick<RecentResponse, 'stale' | 'saved_at'>, all: boolean, now = Date.now()) => r.stale || (HOSTED && r.saved_at !== null && now - r.saved_at * 1000 > listLife(all));

/** Each county loads independently: show snapshot immediately, replace expired ones in background. All:
 * full history, fetched only when needed. When page is open for a long time and then returned, refresh
 * in background; keep old list until updated. */
export function useRecent(counties: County[], all = false) {
  /** Last load time for each county */
  const started = useRef(new Map<string, number>());
  const [state, setState] = useState<Record<string, RecentState>>({});
  const load = useCallback(async (id: string, quiet = false) => {
    const at = Date.now();
    started.current.set(id, at);
    // Start over, discard old results.
    const put = (s: RecentState) => { if (started.current.get(id) === at) setState((old) => ({ ...old, [id]: s })); };
    if (!quiet) put({ phase: 'loading' });
    let shown = quiet;
    try {
      const first = await getRecent(id, false, all);
      // Old service doesn't recognize 'all'; it returns only the last 90 days.
      if (all && !first.all) return put({ phase: 'error', outdated: true });
      if (first.status !== 'ok') {
        if (quiet) throw new Error(first.status);
        return put({ phase: 'error' });
      }
      const stale = isStale(first, all);
      put({ phase: 'ready', refreshing: stale, data: first });
      shown = true;
      if (stale) put({ phase: 'ready', refreshing: false, data: await getRecent(id, true, all, first) });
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

/** Check multiple restaurants at once. Batch processing shows progress; if interrupted, no need to restart. */
const NAME_BATCH = 25;

export function useMine() {
  const [imported, setImported] = useState<ImportResult | null>(null);
  const [results, setResults] = useState<ReadonlyMap<string, Lookup>>(new Map());
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const run = useRef<AbortController | null>(null);
  /** Checking a restaurant individually */
  const [asking, setAsking] = useState<ReadonlySet<string>>(new Set());
  /** Recent visits and restaurant names imported are only in memory. */
  const stays = useRef<Stay[]>([]);
  const names = useRef(new Map<string, PlaceName>());
  const outside = useRef(0);
  const [naming, setNaming] = useState<{ done: number; total: number } | null>(null);
  const namingRun = useRef<AbortController | null>(null);
  /** The restaurant user picks, saved in browser, reused on next import. */
  const [stored, save] = useStored<unknown>(ownKey('matches'), null);
  const choices = useMemo(() => readChoices(stored), [stored]);
  const latest = useRef(choices);
  latest.current = choices;

  /** Whenever stay, restaurant name, or selection changes, regenerate the list of visited restaurants. */
  const rebuild = useCallback(() => setImported(withChoices(stays.current, names.current, latest.current)), []);
  const setChoices = useCallback((next: Choices) => {
    latest.current = next;
    save(Object.keys(next).length ? next : null);
    if (stays.current.length) rebuild();
  }, [save, rebuild]);
  /** Several restaurants have been visited. The imported data hasn't been updated yet, so we'll count
   * those separately. */
  const found = () => withChoices(stays.current, names.current, latest.current).places.length;
  /** Empty means 'not a restaurant'; null means pending confirmation. */
  const decide = useCallback((id: string, shops: Chosen[] | null) => {
    const { [id]: _, ...rest } = latest.current;
    setChoices(shops ? { ...rest, [id]: shops } : rest);
  }, [setChoices]);
  /** Mark multiple at once; don't toggle already selected or ignored ones. */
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

  /** Imported a timeline or several saved lists. away: a few in the lists are outside the region. */
  const take = useCallback((found: Stay[], away = 0) => {
    stop();
    stopNaming();
    stays.current = found;
    outside.current = away;
    rebuild();
  }, [stop, stopNaming, rebuild]);
  /** Server-processed restaurant list with restaurant names already included */
  const show = useCallback((r: ImportResult) => {
    stop();
    stopNaming();
    stays.current = [];
    setImported(r);
  }, [stop, stopNaming]);

  /** Query Google in batches; list results as they come in. Key: from visitor input (browser prompt); if
   * missing, use local .env. Return reason if query incomplete; return null if paused or re-imported. */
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
    // Batch results for a short time before rendering; list and map won't flash one by one.
    const flush = () => {
      if (signal.aborted || !pending.size) return;
      const batch = pending;
      pending = new Map();
      // Don't mask individual findings during this period.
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

  /** Search for a single restaurant in detail view */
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
    // Remember which registration the user selected for this map entry.
    const held = Object.entries(latest.current).filter(([, shops]) => shops.some((s) => !s.id && shopKey(s) === key));
    if (held.length) setChoices({ ...latest.current, ...Object.fromEntries(held.map(([place, shops]) => [place, shops.map((s) => (shopKey(s) === key ? { ...s, reg: id } : s))])) });
    setResults((old) => new Map(old).set(key, r));
  }, [imported, setChoices]);

  /** Importing favorite list, not timeline. No visits, or when they occurred. */
  const saved = stays.current.some((s) => s.saved !== undefined);
  return { stays, saved, away: outside.current, names, choices, decide, decideAll, forget, restore: setChoices, found, take, naming, nameAll, stopNaming, imported, results, progress, show, stop, lookupAll, lookupOne, asking, choose };
}
