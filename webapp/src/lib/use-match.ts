import { useCallback, useEffect, useMemo, useState } from 'react';
import { type Entry, suggest } from './directory';
import type { useMine } from './hooks';
import { lang, t } from './lang';
import { boxOf, type Boxed, calendarOf, type Chosen, groupStays, isLikely, lastIn, metersFrom, monthsOf, type Nearby, nearby, nextOpen, type Option, REACH, shopKey, toggled, toGrid, WIDE } from './match';
import type { Near } from './near';
import { readable } from './places';
import type { Stay } from './timeline';
import type { Place } from './types';
import { useSaved } from './use-saved';

/** List locations: unconfirmed, confirmed, near no stores */
export type Round = 'todo' | 'done' | 'none';
/** List several spots per location first, others with 'More' */
const FIRST = 4;
/** Favorited restaurants: each option must include the address; takes up a lot of space */
const FIRST_SAVED = 3;
const FOUND = 12;
/** Start with only the most recent months, don't show hundreds of locations at once */
const RECENT = 3;

const NO_OPTIONS: Option[] = [];
const NO_STAYS: Stay[] = [];
/** From which month to which month, excluding the latter */
export type Span = readonly [number, number];
interface Queue { likely: Stay[]; rest: Stay[] }
const EMPTY: Queue = { likely: [], rest: [] };

/** One page lists locations over a period; click a restaurant name to add it to the box. The list and
 * map share the same options with matching indices. */
export function useMatch(mine: ReturnType<typeof useMine>, entries: Entry[], ready: boolean) {
  const [round, setRound] = useState<Round | null>(null);
  const [span, setSpan] = useState<Span | null>(null);
  /** When opening or switching time periods, the schedule is prepped. When a restaurant is selected, the
   * location stays in place. */
  const [queue, setQueue] = useState<Queue>(EMPTY);
  const [showRest, setShowRest] = useState(false);
  /** The location currently viewed on the map. Turn the map, and it moves. */
  const [focus, setFocus] = useState<{ id: string | null; turn: number }>({ id: null, turn: 1 });
  /** Expanded all location options */
  const [opened, setOpened] = useState<string | null>(null);
  /** Locations already selected and edited. Unopened locations show a single line. */
  const [editing, setEditing] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [added, setAdded] = useState('');

  const stays = mine.stays.current;
  const grid = useMemo(() => toGrid(entries), [entries]);
  const { saved } = mine;
  const { found: byName, progress: comparing } = useSaved(saved ? stays : NO_STAYS, entries, ready, mine.decideAll);
  const near: Nearby = useMemo(() => (saved ? new Map([...byName].map(([id, m]) => [id, m.options])) : nearby(stays, grid)), [saved, byName, stays, grid]);
  /** Does this location have a restaurant? Check the timeline for nearby dining spots, and the collection
   * for same-named ones. */
  const promising = (s: Stay) => (saved ? !!byName.get(s.id)?.named : isLikely(near.get(s.id)!));
  const groups = useMemo(() => groupStays(stays, mine.names.current, mine.choices, near), [mine.imported, mine.choices, near]);
  const months = useMemo(() => monthsOf(stays), [stays]);
  const calendar = useMemo(() => calendarOf(stays), [stays]);
  /** Still a few unconfirmed for this month? */
  const bars = useMemo(() => months.map((m) => groups.todo.filter((s) => calendar.get(s.id)?.has(m)).length), [months, calendar, groups]);
  const box = useMemo(() => boxOf(stays, mine.choices), [stays, mine.choices]);
  const range: Span = span ?? [Math.max(0, months.length - RECENT), months.length];

  const look = (id: string | null) => setFocus((old) => (old.id === id ? old : { id, turn: old.turn + 1 }));
  const fill = (which: Round, [from, to]: Span) => {
    let list = groups[which];
    if (which === 'todo' && !saved) {
      const inside = months.slice(from, to);
      const last = new Map(list.map((s) => [s.id, lastIn(calendar, s.id, inside)]));
      list = list.filter((s) => last.get(s.id)).sort((a, b) => last.get(b.id)! - last.get(a.id)!);
    }
    const next = which === 'todo' ? { likely: list.filter(promising), rest: list.filter((s) => !promising(s)) } : { likely: list, rest: [] };
    setQueue(next);
    setShowRest(saved && !next.likely.length);
    setOpened(null);
    setEditing(null);
    setText('');
    look((next.likely[0] ?? next.rest[0])?.id ?? null);
  };
  const open = (which: Round) => {
    if (!groups[which].length) return;
    setAdded('');
    setRound(which);
    fill(which, range);
  };
  const pickSpan = (next: Span) => {
    setSpan(next);
    fill('todo', next);
  };
  const close = useCallback(() => setRound(null), []);
  // Importing a new one overrides the original time period.
  useEffect(() => {
    close();
    setSpan(null);
  }, [stays, close]);

  const found = useMemo(() => {
    const stay = stays.find((s) => s.id === opened);
    if (!stay || !text.trim()) return null;
    const tips = suggest(entries, text, stay.lat === null || stay.lng === null ? null : [stay.lng, stay.lat], FOUND);
    const shops = tips.flatMap((x) => (x.kind === 'shop' ? [x.shop] : x.shops.slice(0, 3)));
    return [...new Map(shops.map((shop) => [shopKey(shop), { shop, meters: metersFrom(stay, shop) }])).values()].slice(0, FOUND);
  }, [stays, opened, text, entries]);

  /** List a few restaurants when not expanded */
  const first = (all: Option[]) => (saved ? all.slice(0, FIRST_SAVED) : all.filter((o) => o.meters <= REACH).slice(0, FIRST));
  /** The restaurant listed at this location. Selected ones remain visible, even when searched by
   * restaurant name. */
  const optionsOf = (stay: Stay): Option[] => {
    const all = near.get(stay.id) ?? NO_OPTIONS;
    const listed = stay.id === opened ? found ?? all : first(all);
    const keys = new Set(listed.map((o) => shopKey(o.shop)));
    return [...listed, ...(mine.choices[stay.id] ?? []).filter((s) => !keys.has(shopKey(s))).map((shop) => ({ shop, meters: metersFrom(stay, shop) }))];
  };
  const stay = (round && focus.id && stays.find((s) => s.id === focus.id)) || null;

  /** An answer is in: the highlight and the map go on to the next stop still waiting for one. */
  const goOn = (id: string) => {
    const next = nextOpen(showRest ? [...queue.likely, ...queue.rest] : queue.likely, id, mine.choices);
    // A new turn even when it was already the highlighted one, so that it scrolls back into view.
    setFocus((old) => ({ id: next, turn: old.turn + 1 }));
  };

  const toggle = (id: string, shop: Chosen) => {
    const next = toggled(mine.choices[id], shop);
    setAdded(next && next.length > (mine.choices[id]?.length ?? 0) ? readable(shop.name) : '');
    mine.decide(id, next);
    // Select then collapse. Don't collapse the one you've opened to edit—keep it open to select more.
    if (id !== editing) {
      setEditing(null);
      setOpened(null);
    }
    if (next && id !== editing) goOn(id);
    else look(id);
  };
  const expand = (id: string) => {
    setText('');
    setOpened((old) => (old === id ? null : id));
    // Circle size changes dynamically; map needs realignment.
    setFocus((old) => ({ id, turn: old.turn + 1 }));
  };
  const edit = (id: string | null) => {
    setEditing(id);
    setOpened(null);
    if (id) look(id);
    else if (editing) goOn(editing);
  };
  const ignore = (id: string) => {
    if (opened === id) setOpened(null);
    mine.decide(id, []);
    goOn(id);
  };
  /** Pull out: remove any location that has been selected */
  const remove = ({ shop, from }: Boxed) => {
    setAdded('');
    for (const id of from) mine.decide(id, toggled(mine.choices[id], shop));
  };

  const wide = !!stay && stay.id === opened;
  const ring: Near | null = useMemo(() => (stay && !saved && stay.lat !== null && stay.lng !== null
    ? { lat: stay.lat, lng: stay.lng, label: '', miles: (wide ? WIDE : REACH) / 1609.344, me: false, fixed: true } : null), [stay, saved, wide]);
  /** Options on the map: selected are solid, not selected are hollow */
  const pins = useMemo(() => {
    const on = new Set((stay && mine.choices[stay.id])?.map(shopKey));
    return (stay ? optionsOf(stay) : NO_OPTIONS).map(({ shop, meters }, i): Place => ({
      key: shopKey(shop), id: null, name: readable(shop.name), where: [readable(shop.address), readable(shop.city)].filter(Boolean).join(', '), zip: shop.zip,
      county: shop.county, lat: shop.lat, lng: shop.lng, approx: false, kind: 'unknown', badge: String(i + 1), guess: !on.has(shopKey(shop)),
      passedOn: null, past: false, tag: '', summary: saved ? '' : metersText(meters), extra: '', warning: '', link: '', candidates: [],
    }));
  }, [stay, opened, found, near, mine.choices, lang()]);

  return {
    round, groups, months, bars, range, queue, showRest, focus: stay?.id ?? null, opened, editing, text, added, box, ring, pins, turn: focus.turn,
    choices: mine.choices, optionsOf, saved,
    /** Comparing saved restaurant names with registered ones */
    comparing,
    promising,
    /** When collapsed, are any restaurants hidden? */
    more: (s: Stay) => { const all = near.get(s.id) ?? NO_OPTIONS; return all.length - first(all).length; },
    /** Most recent visit time within the period */
    when: (s: Stay) => (round === 'todo' && lastIn(calendar, s.id, months.slice(...range))) || s.last,
    open, close, pickSpan, toggle, expand, edit, ignore, remove, setText, look, undo: (id: string) => mine.decide(id, null), openRest: () => {
      setShowRest(true);
      if (!stay) look(queue.rest.find((s) => !mine.choices[s.id])?.id ?? null);
    },
    /** Clicked an icon on the map */
    tapPin: (key: string) => {
      const shop = stay && optionsOf(stay).find((o) => shopKey(o.shop) === key)?.shop;
      if (shop) toggle(stay.id, shop);
    },
  };
}
export type Match = ReturnType<typeof useMatch>;

export function metersText(m: number): string {
  if (!Number.isFinite(m)) return '';
  if (m > 1000) return t(`约 ${(m / 1000).toFixed(1)} 公里`, `about ${(m / 1609.344).toFixed(1)} mi`);
  const near = Math.max(10, Math.round(m / 10) * 10);
  return t(`约 ${near} 米`, `about ${Math.max(30, Math.round((m * 3.281) / 10) * 10)} ft`);
}
