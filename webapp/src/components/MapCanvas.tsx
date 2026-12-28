import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { type Bounds, MapEngine, type Padding } from '../map/engine';
import type { Look, Theme } from '../map/style';
import type { Place } from '../lib/types';
import type { Near } from '../lib/near';
import type { Zips } from '../lib/zips';
import { stackKey } from '../map/stacks';
import { PlaceCard } from './PlaceCard';
import { StackCard } from './StackCard';
import type { Lang } from '../lib/lang';

interface Props {
  places: Place[];
  selected: string | null;
  hovered: string | null;
  /** Tap icon on mobile, showing small card for restaurant */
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
  /** Radius in miles when placing pins, null otherwise */
  placing: number | null;
  /** Zoom map to show all stores when visit count changes */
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
  /** The marker whose shops are listed */
  const [stack, setStack] = useState<string | null>(null);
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
      stack: setStack,
    });
    engine.current = e;
    setSlot(e.card);
    return () => e.destroy();
  }, []);
  // No mouse on mobile—only tap to select; on desktop, restaurants already open in detail don't show
  // popup cards.
  const key = picking || placing !== null ? null : phone ? carded : tip === selected ? null : tip;
  const listed = useMemo(() => (stack ? places.filter((p) => stackKey(p) === stack) : []), [stack, places]);
  const open = listed.length > 1 && !picking && placing === null;
  const shown = key && !open ? places.find((p) => p.key === key) : undefined;
  // Order matters: fetch data and blanks first, then zoom and highlight
  useEffect(() => engine.current?.setBase(theme, look), [theme, look]);
  useEffect(() => engine.current?.relabel(), [language]);
  useEffect(() => engine.current?.setPhone(phone), [phone]);
  useEffect(() => engine.current?.setPadding(padding), [padding]);
  useEffect(() => engine.current?.setPlaces(places), [places]);
  useEffect(() => engine.current?.setZips(zips, picked, picking), [zips, picked, picking]);
  useEffect(() => engine.current?.setNear(near, placing), [near, placing]);
  useEffect(() => engine.current?.setFocus(selected ?? carded, hovered), [selected, carded, hovered]);
  useEffect(() => { if (fitKey) engine.current?.fit(); }, [fitKey]);
  useEffect(() => { if (selected) engine.current?.show(selected); }, [selected]);

  const anchor = open ? stack : shown?.key ?? null;
  useEffect(() => engine.current?.setCard(anchor, phone || open), [anchor, phone, open]);

  return (
    <>
      <div ref={box} className="h-full w-full" />
      {slot && open && createPortal(<StackCard key={stack} places={listed} onPick={(k) => { setStack(null); onOpen(k); }} onClose={() => setStack(null)} />, slot)}
      {slot && shown && createPortal(<PlaceCard key={shown.key} place={shown} onOpen={phone ? () => onOpen(shown.key) : undefined} />, slot)}
    </>
  );
}
