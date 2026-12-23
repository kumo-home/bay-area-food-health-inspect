import { useEffect, useRef } from 'react';
import { type Bounds, MapEngine, type Padding } from '../map/engine';
import type { Theme } from '../map/style';
import type { Place } from '../lib/types';
import type { Zips } from '../lib/zips';

interface Props {
  places: Place[];
  selected: string | null;
  hovered: string | null;
  theme: Theme;
  padding: Padding;
  zips: Zips | null;
  picked: string[];
  picking: boolean;
  /** 数字变化时把地图缩放到能看到所有店 */
  fitKey: number;
  onSelect(key: string | null): void;
  onBounds(b: Bounds): void;
  onBaseMapFailed(): void;
  onLocateFailed(): void;
  onMoved(): void;
  onZip(code: string): void;
}

export default function MapCanvas({ places, selected, hovered, theme, padding, zips, picked, picking, fitKey, onSelect, onBounds, onBaseMapFailed, onLocateFailed, onMoved, onZip }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const engine = useRef<MapEngine | null>(null);
  const handlers = useRef({ onSelect, onBounds, onBaseMapFailed, onLocateFailed, onMoved, onZip });
  handlers.current = { onSelect, onBounds, onBaseMapFailed, onLocateFailed, onMoved, onZip };
  const start = useRef({ theme, padding });

  useEffect(() => {
    const e = new MapEngine(box.current!, start.current.theme, start.current.padding, {
      select: (k) => handlers.current.onSelect(k),
      bounds: (b) => handlers.current.onBounds(b),
      baseMapFailed: () => handlers.current.onBaseMapFailed(),
      locateFailed: () => handlers.current.onLocateFailed(),
      moved: () => handlers.current.onMoved(),
      zip: (code) => handlers.current.onZip(code),
    });
    engine.current = e;
    return () => e.destroy();
  }, []);
  // 顺序有意义：先换数据和留白，再缩放和高亮
  useEffect(() => engine.current?.setTheme(theme), [theme]);
  useEffect(() => engine.current?.setPadding(padding), [padding]);
  useEffect(() => engine.current?.setPlaces(places), [places]);
  useEffect(() => engine.current?.setZips(zips, picked, picking), [zips, picked, picking]);
  useEffect(() => engine.current?.setFocus(selected, hovered), [selected, hovered]);
  useEffect(() => { if (fitKey) engine.current?.fit(); }, [fitKey]);
  useEffect(() => { if (selected) engine.current?.show(selected); }, [selected]);

  return <div ref={box} className="h-full w-full" />;
}
