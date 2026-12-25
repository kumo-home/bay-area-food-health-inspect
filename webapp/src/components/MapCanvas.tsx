import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { type Bounds, MapEngine, type Padding } from '../map/engine';
import type { Look, Theme } from '../map/style';
import type { Place } from '../lib/types';
import type { Near } from '../lib/near';
import type { Zips } from '../lib/zips';
import { PlaceCard } from './PlaceCard';
import type { Lang } from '../lib/lang';

interface Props {
  places: Place[];
  selected: string | null;
  hovered: string | null;
  /** 手机上点了图标、正显示小卡片的店 */
  carded: string | null;
  phone: boolean;
  theme: Theme;
  look: Look;
  language: Lang;
  padding: Padding;
  zips: Zips | null;
  picked: string[];
  picking: boolean;
  near: Near | null;
  /** 正在放图钉时是要找的半径（英里），平时是 null */
  placing: number | null;
  /** 数字变化时把地图缩放到能看到所有店 */
  fitKey: number;
  onSelect(key: string | null): void;
  onBounds(b: Bounds): void;
  onBaseMapFailed(): void;
  onLocateFailed(): void;
  onLocated(at: { lat: number; lng: number }): void;
  onMoved(): void;
  onZip(code: string): void;
  onDropped(at: { lat: number; lng: number }): void;
  onOpen(key: string): void;
}

export default function MapCanvas({ places, selected, hovered, carded, phone, theme, look, language, padding, zips, picked, picking, near, placing, fitKey, onSelect, onBounds, onBaseMapFailed, onLocateFailed, onLocated, onMoved, onZip, onDropped, onOpen }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const engine = useRef<MapEngine | null>(null);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [tip, setTip] = useState<string | null>(null);
  const handlers = useRef({ onSelect, onBounds, onBaseMapFailed, onLocateFailed, onLocated, onMoved, onZip, onDropped });
  handlers.current = { onSelect, onBounds, onBaseMapFailed, onLocateFailed, onLocated, onMoved, onZip, onDropped };
  const start = useRef({ theme, look, padding });

  useEffect(() => {
    const e = new MapEngine(box.current!, start.current.theme, start.current.look, start.current.padding, {
      select: (k) => handlers.current.onSelect(k),
      bounds: (b) => handlers.current.onBounds(b),
      baseMapFailed: () => handlers.current.onBaseMapFailed(),
      locateFailed: () => handlers.current.onLocateFailed(),
      located: (at) => handlers.current.onLocated(at),
      moved: () => handlers.current.onMoved(),
      zip: (code) => handlers.current.onZip(code),
      dropped: (at) => handlers.current.onDropped(at),
      hover: setTip,
    });
    engine.current = e;
    setSlot(e.card);
    return () => e.destroy();
  }, []);
  // 手机上没有鼠标，只认点选；电脑上右边已经打开明细的店不再弹卡片
  const key = picking || placing !== null ? null : phone ? carded : tip === selected ? null : tip;
  const shown = key ? places.find((p) => p.key === key) : undefined;
  // 顺序有意义：先换数据和留白，再缩放和高亮
  useEffect(() => engine.current?.setBase(theme, look), [theme, look]);
  useEffect(() => engine.current?.relabel(), [language]);
  useEffect(() => engine.current?.setPadding(padding), [padding]);
  useEffect(() => engine.current?.setPlaces(places), [places]);
  useEffect(() => engine.current?.setZips(zips, picked, picking), [zips, picked, picking]);
  useEffect(() => engine.current?.setNear(near, placing), [near, placing]);
  useEffect(() => engine.current?.setFocus(selected ?? carded, hovered), [selected, carded, hovered]);
  useEffect(() => { if (fitKey) engine.current?.fit(); }, [fitKey]);
  useEffect(() => { if (selected) engine.current?.show(selected); }, [selected]);

  useEffect(() => engine.current?.setCard(shown?.key ?? null, phone), [shown?.key, phone]);

  return (
    <>
      <div ref={box} className="h-full w-full" />
      {slot && shown && createPortal(<PlaceCard key={shown.key} place={shown} onOpen={phone ? () => onOpen(shown.key) : undefined} />, slot)}
    </>
  );
}
