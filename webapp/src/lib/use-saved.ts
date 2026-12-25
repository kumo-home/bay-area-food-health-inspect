import { useEffect, useRef, useState } from 'react';
import type { Entry } from './directory';
import { type Choices, toGrid } from './match';
import { matchSaved, type SavedMatch, toNames } from './saved-match';
import type { Stay } from './timeline';
import type { Shop } from './types';

/** 一次最多连续算这么久（毫秒），算完歇一下，页面不会卡住 */
const SLICE = 30;
type Found = ReadonlyMap<string, SavedMatch>;
const NOTHING: Found = new Map();

/** 收藏的店和登记的店比一遍。几百家要算几秒。对得准的交给 onSure，每次导入每家只给一次，用户拿出去的不会又放回来 */
export function useSaved(stays: Stay[], entries: Entry[], ready: boolean, onSure: (sure: Choices) => void) {
  const [result, setResult] = useState<{ stays: Stay[]; entries: number; found: Found } | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const given = useRef<{ stays: Stay[]; ids: Set<string> } | null>(null);
  const tell = useRef(onSure);
  tell.current = onSure;
  const fresh = result?.stays === stays;
  // 切到别的视图时店名表会先空一下，算过的不用再算
  const settled = !stays.length || !ready || !entries.length || (fresh && result.entries === entries.length);

  useEffect(() => {
    if (settled) return;
    let timer = 0;
    const found = new Map<string, SavedMatch>();
    let index: { names: ReturnType<typeof toNames>; grid: ReturnType<typeof toGrid> } | null = null;
    const step = () => {
      const stop = performance.now() + SLICE;
      index ??= { names: toNames(entries), grid: toGrid(entries) };
      while (found.size < stays.length && performance.now() < stop) {
        const s = stays[found.size]!;
        found.set(s.id, matchSaved(index.names, index.grid, s));
      }
      if (found.size < stays.length) {
        setProgress({ done: found.size, total: stays.length });
        timer = setTimeout(step);
        return;
      }
      if (given.current?.stays !== stays) given.current = { stays, ids: new Set() };
      const { ids } = given.current;
      const sure = [...found].flatMap(([id, m]): [string, Shop[]][] => (m.sure && !ids.has(id) ? [[id, [m.sure]]] : []));
      for (const [id] of sure) ids.add(id);
      setProgress(null);
      setResult({ stays, entries: entries.length, found });
      if (sure.length) tell.current(Object.fromEntries(sure.reverse())); // 后放的在盒子最上面
    };
    setProgress({ done: 0, total: stays.length });
    timer = setTimeout(step);
    return () => {
      clearTimeout(timer);
      setProgress(null);
    };
  }, [stays, entries, settled]);

  return { found: fresh ? result.found : NOTHING, progress: settled ? null : progress ?? { done: 0, total: stays.length } };
}
