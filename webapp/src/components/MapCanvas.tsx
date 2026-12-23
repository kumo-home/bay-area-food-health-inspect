import { useEffect, useRef } from 'react';
import { type Bounds, MapEngine, type Padding } from '../map/engine';
import type { Theme } from '../map/style';
import type { Place } from '../lib/types';

interface Props {
  places: Place[];
  selected: string | null;
  hovered: string | null;
  theme: Theme;
  padding: Padding;
  /** 数字变化时把地图缩放到能看到所有店 */
  fitKey: number;
  onSelect(key: string | null): void;
  onBounds(b: Bounds): void;
  onBaseMapFailed(): void;
  onLocateFailed(): void;
}

export default function MapCanvas({ places, selected, hovered, theme, padding, fitKey, onSelect, onBounds, onBaseMapFailed, onLocateFailed }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const engine = useRef<MapEngine | null>(null);
  const handlers = useRef({ onSelect, onBounds, onBaseMapFailed, onLocateFailed });
  handlers.current = { onSelect, onBounds, onBaseMapFailed, onLocateFailed };
  const start = useRef({ theme, padding });

  useEffect(() => {
    const e = new MapEngine(box.current!, start.current.theme, start.current.padding, {
      select: (k) => handlers.current.onSelect(k),
      bounds: (b) => handlers.current.onBounds(b),
      baseMapFailed: () => handlers.current.onBaseMapFailed(),
      locateFailed: () => handlers.current.onLocateFailed(),
    });
    engine.current = e;
    return () => e.destroy();
  }, []);
  // 顺序有意义：先换数据和留白，再缩放和高亮
  useEffect(() => engine.current?.setTheme(theme), [theme]);
  useEffect(() => engine.current?.setPadding(padding), [padding]);
  useEffect(() => engine.current?.setPlaces(places), [places]);
  useEffect(() => engine.current?.setFocus(selected, hovered), [selected, hovered]);
  useEffect(() => { if (fitKey) engine.current?.fit(); }, [fitKey]);
  useEffect(() => { if (selected) engine.current?.show(selected); }, [selected]);

  return <div ref={box} className="h-full w-full" />;
}
