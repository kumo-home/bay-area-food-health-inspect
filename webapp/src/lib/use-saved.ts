import { useEffect, useRef, useState } from 'react';
import type { Entry } from './directory';
import { type Choices, toGrid } from './match';
import { matchSaved, type SavedMatch, toNames } from './saved-match';
import type { Stay } from './timeline';
import type { Shop } from './types';

/** Calculate at most for this long (milliseconds) continuously, then pause. Page won't freeze. */
const SLICE = 30;
type Found = ReadonlyMap<string, SavedMatch>;
const NOTHING: Found = new Map();

/** Compare saved shops with registered shops. Hundreds to count in seconds. Matched results go to
 * onSure. Each import gets one match per shop. User-exported shops won't be returned. */
export function useSaved(stays: Stay[], entries: Entry[], ready: boolean, onSure: (sure: Choices) => void) {
  const [result, setResult] = useState<{ stays: Stay[]; entries: number; found: Found } | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const given = useRef<{ stays: Stay[]; ids: Set<string> } | null>(null);
  const tell = useRef(onSure);
  tell.current = onSure;
  const fresh = result?.stays === stays;
  // When switching views, the restaurant name list briefly blanks out; once processed, don't reprocess.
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
      if (sure.length) tell.current(Object.fromEntries(sure.reverse())); // The latest inspection is at the top of the box.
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
