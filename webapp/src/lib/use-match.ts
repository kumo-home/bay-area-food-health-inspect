import { useCallback, useEffect, useMemo, useState } from 'react';
import { type Entry, suggest } from './directory';
import type { useMine } from './hooks';
import { lang, t } from './lang';
import { boxOf, type Boxed, calendarOf, type Chosen, groupStays, isLikely, lastIn, metersFrom, monthsOf, type Nearby, nearby, type Option, REACH, shopKey, toggled, toGrid, WIDE } from './match';
import type { Near } from './near';
import { readable } from './places';
import type { Stay } from './timeline';
import type { Place } from './types';
import { useSaved } from './use-saved';

/** 列哪些地点：还没确认的、已经确认的、附近没有店的 */
export type Round = 'todo' | 'done' | 'none';
/** 每个地点先列这么多家，其余点“更多” */
const FIRST = 4;
/** 收藏的店，每个选项要写地址，占的地方大 */
const FIRST_SAVED = 3;
const FOUND = 12;
/** 一开始只看最近几个月，不把几百个地点一次摆出来 */
const RECENT = 3;

const NO_OPTIONS: Option[] = [];
const NO_STAYS: Stay[] = [];
/** 从第几个月到第几个月，不含后一个 */
export type Span = readonly [number, number];
interface Queue { likely: Stay[]; rest: Stay[] }
const EMPTY: Queue = { likely: [], rest: [] };

/** 一页列出一段时间里的地点，点一下店名就放进盒子。列表和地图用同一份选项，序号对得上 */
export function useMatch(mine: ReturnType<typeof useMine>, entries: Entry[], ready: boolean) {
  const [round, setRound] = useState<Round | null>(null);
  const [span, setSpan] = useState<Span | null>(null);
  /** 打开或换时间段时排好的。选了一家，那个地点还留在原处 */
  const [queue, setQueue] = useState<Queue>(EMPTY);
  const [showRest, setShowRest] = useState(false);
  /** 地图上正在看的地点。turn 变了地图就移过去 */
  const [focus, setFocus] = useState<{ id: string | null; turn: number }>({ id: null, turn: 1 });
  /** 展开了全部选项的地点 */
  const [opened, setOpened] = useState<string | null>(null);
  /** 已经选过、又点开来改的地点。没点开的收成一行 */
  const [editing, setEditing] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [added, setAdded] = useState('');

  const stays = mine.stays.current;
  const grid = useMemo(() => toGrid(entries), [entries]);
  const { saved } = mine;
  const { found: byName, progress: comparing } = useSaved(saved ? stays : NO_STAYS, entries, ready, mine.decideAll);
  const near: Nearby = useMemo(() => (saved ? new Map([...byName].map(([id, m]) => [id, m.options])) : nearby(stays, grid)), [saved, byName, stays, grid]);
  /** 这个地点列出来的店里有没有像样的：时间线看附近有没有餐饮店，收藏看有没有同名的 */
  const promising = (s: Stay) => (saved ? !!byName.get(s.id)?.named : isLikely(near.get(s.id)!));
  const groups = useMemo(() => groupStays(stays, mine.names.current, mine.choices, near), [mine.imported, mine.choices, near]);
  const months = useMemo(() => monthsOf(stays), [stays]);
  const calendar = useMemo(() => calendarOf(stays), [stays]);
  /** 每个月还有几个没确认的 */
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
  // 又导入了一份，原来的时间段就作废了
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

  /** 没展开时先列的几家 */
  const first = (all: Option[]) => (saved ? all.slice(0, FIRST_SAVED) : all.filter((o) => o.meters <= REACH).slice(0, FIRST));
  /** 这个地点现在列出来的店。选了的一直看得见，哪怕是按店名找来的 */
  const optionsOf = (stay: Stay): Option[] => {
    const all = near.get(stay.id) ?? NO_OPTIONS;
    const listed = stay.id === opened ? found ?? all : first(all);
    const keys = new Set(listed.map((o) => shopKey(o.shop)));
    return [...listed, ...(mine.choices[stay.id] ?? []).filter((s) => !keys.has(shopKey(s))).map((shop) => ({ shop, meters: metersFrom(stay, shop) }))];
  };
  const stay = (round && focus.id && stays.find((s) => s.id === focus.id)) || null;

  const toggle = (id: string, shop: Chosen) => {
    const next = toggled(mine.choices[id], shop);
    setAdded(next && next.length > (mine.choices[id]?.length ?? 0) ? readable(shop.name) : '');
    mine.decide(id, next);
    // 选完就收起来。点开来改的先不收，可以接着选几家
    if (id !== editing) {
      setEditing(null);
      setOpened(null);
    }
    look(id);
  };
  const expand = (id: string) => {
    setText('');
    setOpened((old) => (old === id ? null : id));
    // 圈的大小跟着变，地图要重新对一次
    setFocus((old) => ({ id, turn: old.turn + 1 }));
  };
  const edit = (id: string | null) => {
    setEditing(id);
    setOpened(null);
    if (id) look(id);
  };
  const ignore = (id: string) => {
    if (opened === id) setOpened(null);
    mine.decide(id, []);
  };
  /** 从盒子里拿出来：选过它的地点都去掉它 */
  const remove = ({ shop, from }: Boxed) => {
    setAdded('');
    for (const id of from) mine.decide(id, toggled(mine.choices[id], shop));
  };

  const wide = !!stay && stay.id === opened;
  const ring: Near | null = useMemo(() => (stay && !saved && stay.lat !== null && stay.lng !== null
    ? { lat: stay.lat, lng: stay.lng, label: '', miles: (wide ? WIDE : REACH) / 1609.344, me: false, fixed: true } : null), [stay, saved, wide]);
  /** 画在地图上的选项：选中的是实心，没选的是空心 */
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
    /** 正在拿收藏的店名和登记的比 */
    comparing,
    promising,
    /** 没展开时有没有藏起来的店 */
    more: (s: Stay) => { const all = near.get(s.id) ?? NO_OPTIONS; return all.length - first(all).length; },
    /** 时间段里最近一次去的时间 */
    when: (s: Stay) => (round === 'todo' && lastIn(calendar, s.id, months.slice(...range))) || s.last,
    open, close, pickSpan, toggle, expand, edit, ignore, remove, setText, look, undo: (id: string) => mine.decide(id, null), openRest: () => setShowRest(true),
    /** 点了地图上的图标 */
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
