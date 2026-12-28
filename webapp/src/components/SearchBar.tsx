import * as region from '#region';
import { IconArrowLeft, IconBuilding, IconBuildingStore, IconChevronRight, IconChevronUp, IconCurrentLocation, IconHistory, IconLoader2, IconMap2, IconMapPin, IconMapPinPlus, IconMapSearch, IconSearch, IconX } from '@tabler/icons-react';
import clsx from 'clsx';
import { type KeyboardEvent, type ReactNode, type Ref, useEffect, useMemo, useRef, useState } from 'react';
import { findAddress, findPlaces, HOSTED, suggestAddress } from '../lib/api';
import { type Entry, hasCjk, type Loaded, otherUnit, type Point, signs, suggest as suggestShops, type Tip } from '../lib/directory';
import { byMonth, foundShops, type Live, newLive, SETTLE } from '../lib/find';
import { groupLine } from '../lib/groups';
import { guess, halfTyped, type Near, nearName, wantsSuggest } from '../lib/near';
import { findOffices, mealsFirst, nearOffice, officeLeads, type Office, officeLabel, shopsIn } from '../lib/offices';
import { readable } from '../lib/places';
import { shopTypeName } from '../lib/shop-types';
import type { AddressHit, AddressStatus, County, Place, Shop, Suggestion } from '../lib/types';
import { loadZips, noZip, takeZips, zipText } from '../lib/zips';
import { IconButton, Mark, PlaceMark, Miles, Out } from './ui';
import { t } from '../lib/lang';

interface Props {
  ref: Ref<HTMLInputElement>;
  text: string;
  onText(v: string): void;
  /** Restaurants or establishments with names or addresses containing these terms: county, placard,
   * restaurant, visits, street number, violation */
  shops: Place[];
  issues: boolean;
  loading: boolean;
  /** Server can show address while processing */
  suggest: boolean;
  onShop(key: string): void;
  /** Places registered in the one office building that the text means; null until the list is there */
  inside: Place[] | null;
  onInside(key: string): void;
  near: Near | null;
  onNear(n: Near | null): void;
  miles: string;
  onMiles(v: string): void;
  picked: string[];
  onPicked(zips: string[]): void;
  onPickOnMap(): void;
  onDropPin(): void;
  inMap: boolean;
  onInMap(v: boolean): void;
  onHide(): void;
  /** Only show when checking a restaurant not on the list */
  official: Official | null;
}

export interface Official {
  counties: County[];
  entries: Entry[];
  loaded: Loaded;
  /** Map center: restaurants with closest distance, same name first */
  center(): Point | null;
  history: Shop[];
  onClearHistory(): void;
  onOpen(shop: Shop): void;
}

/** Building codes stay in capitals: APPLE-TA09 */
const officeName = (name: string) => readable(name).replace(/\b(?:[a-z]{2,4}\d+[a-z]?|mk)\b/gi, (w) => w.toUpperCase());
/** Rows for the registrations in an office building. A few hold over fifty coffee corners. */
const MOST = 6;

function Row({ icon, title, note, more, onClick }: { icon: ReactNode; title: ReactNode; note?: ReactNode; /** Click for more details */ more?: boolean; onClick(): void }) {
  return (
    <button type="button" onClick={onClick} className="flex min-h-12 w-full items-center gap-3 rounded-lg px-3 py-2 text-left -outline-offset-2 hover:bg-sunken">
      <span className="flex w-5 shrink-0 justify-center text-muted">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate">{title}</span>
        {note && <span className="block text-[13px] text-muted">{note}</span>}
      </span>
      {more && <IconChevronRight size={16} className="shrink-0 text-muted" />}
    </button>
  );
}

const at = (s: Shop) => [readable(s.address), readable(s.city)].filter(Boolean).join(', ');
const former = (now: string) => t(`可能是 ${now} 改名前的登记`, `Possibly registered before it became ${now}`);
/** Name comes from the restaurant on the map. First, explain what you'll see. */
const about = (s: Shop) => [at(s), s.now ? former(s.now) : (s.sign === 2 || s.sign === 4) ? t('登记名可能不同', 'May be registered under another name') : s.sign === 3 && t('县里可能没有登记', 'May not be in county records')].filter(Boolean).join(' · ');
const store = <IconBuildingStore size={20} />;

const failed = (status: Exclude<AddressStatus, 'ok'>) => ({
  unavailable: t('地址查询暂时连不上，请稍后再试，或者改搜邮编。', 'Address search is not responding. Try again later, or search by ZIP code.'),
  refused: HOSTED ? t('地址查询暂时用不了，请改搜邮编。', 'Address search is not available right now. Try a ZIP code instead.')
    : t('Esri 没有接受这次查询。请检查 .env 里的 ARCGIS_API_KEY、它的 Geocoding 权限，和这个月的额度。', 'Esri refused this request. Check ARCGIS_API_KEY in .env, its Geocoding permission and this month’s quota.'),
})[status];

/** Can't find it? Check Google Maps for name and address. Open only when clicked. */
const OnGoogle = ({ name, note }: { name: string; note: string }) => (
  <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${name} ${region.hint}`)}`} target="_blank" rel="noreferrer" className="flex min-h-12 w-full items-center gap-3 rounded-lg px-3 py-2 -outline-offset-2 hover:bg-sunken">
    <span className="flex w-5 shrink-0 justify-center text-muted"><IconMapSearch size={20} /></span>
    <span className="min-w-0 flex-1"><span className="block truncate">{t('在 Google 地图找：', 'Find on Google Maps: ')}<b className="font-semibold">{name}</b></span><span className="block text-[13px] text-muted">{note}</span></span>
  </a>
);

/** Still pending: spinner + one sentence */
const Loading = ({ children }: { children: ReactNode }) => (
  <p className="flex min-h-9 items-center gap-3 px-3 py-1.5 text-[13px] text-muted">
    <span className="flex w-5 shrink-0 justify-center"><IconLoader2 size={18} aria-hidden className="animate-spin" /></span>
    <span className="min-w-0">{children}</span>
  </p>
);
/** Results are displayed at the bottom of the menu even when long, so you don't know it's still loading
 * until you scroll to the end. */
const STUCK = 'sticky -bottom-2 -mx-2 border-line not-first:border-t bg-surface px-2 pb-1 last:-mb-2 last:rounded-b-2xl';

/** Current results. Show counties that returned first; those that didn't return are listed as 'no data'. */
function Found({ live, signs, onOpen, onSign, onRetry, onByName }: { live: Live; /** Restaurant on the map */ signs: Shop[]; onOpen(s: Shop): void; onSign(s: Shop): void; onRetry(): void; onByName(s: Shop): void }) {
  const { same, near, more, english } = foundShops(live.got);
  const names = (list: County[]) => list.map((c) => c.name.replace(/ County$/, '')).join(t('、', ', '));
  const row = (s: Shop & { closed?: boolean }) => <Row key={s.id} icon={store} title={readable(s.name)} note={[at(s), live.pick && otherUnit(live.pick.address, s.address) ? t('单元号不同，多半是另一家', 'Different unit, probably another place') : s.closed ? t('许可证已关闭', 'Permit closed') : s.last && t(`最近检查 ${byMonth(s.last)}`, `Last inspected ${byMonth(s.last)}`)].filter(Boolean).join(' · ')} onClick={() => onOpen(s)} />;
  const done = !live.waiting.length;
  const rest = done || (live.settled && !live.pick);
  const text = 'px-3 py-2 text-[13px] text-muted';
  return (
    <>
      {live.pick && done && (same.length > 0 || near.length > 0) && <p className={text}>{t(`县里没有唯一对得上“${live.pick.name}”的登记。这个地址登记的如下，可能是同一家用了别的名字，也可能店已经换了：`, `No single registration matches “${live.pick.name}”. These are registered at this address. It may be the same place under another name, or a different one that replaced it:`)}</p>}
      {same.slice(0, 60).map(row)}
      {rest && signs.length > 0 && <p className={text}>{signs.some((s) => s.now) ? t('登记名可能不同的店：', 'May be registered under another name:') : t('地图上也叫这个名字的店：', 'Also called this on the map:')}</p>}
      {rest && signs.map((s, i) => <Row key={`sign${i}`} icon={store} title={readable(s.name)} note={about(s)} onClick={() => onSign(s)} />)}
      {near.length > 0 && rest && <p className={text}>{same.length ? t('名字相近的', 'Similar names') : !done ? t('还没查到同名的，先列出名字相近的：', 'No exact match so far. Similar names:') : t('没有同名的，名字相近的有：', 'No exact match. Similar names:')}</p>}
      {rest && near.slice(0, 20).map(row)}
      {live.pick && done && <Row icon={<IconSearch size={20} />} title={<>{t('改按店名查：', 'Search by name: ')}<b className="font-semibold">{live.pick.name}</b></>} onClick={() => onByName(live.pick!)} />}
      {done && !live.pick && !english && !same.length && !signs.length && guess(live.text) !== 'address' && <OnGoogle name={live.text} note={t('看到地址后，回来按地址搜', 'Then search here by its address')} />}
      <div role="status" className={clsx((!done || live.down.length > 0) && STUCK)}>
        {!done && <Loading>{live.got.length + live.down.length ? t(`还在查 ${names(live.waiting)}…`, `Still searching ${names(live.waiting)}…`) : t(`正在查 ${names(live.waiting)}…`, `Searching ${names(live.waiting)}…`)}</Loading>}
        {done && english && <p className={text}>{t('官方只登记英文名，请改搜英文店名或地址。', 'Counties register names in English letters. Search by English name or by address.')}</p>}
        {done && !english && !same.length && !near.length && !signs.length && live.down.length < live.got.length + live.down.length && <p className={text}>{live.pick ? t('县里在这个地址没有登记。店名来自地图数据，可能登记在别的地址，或者还没有出现在公开数据里。', 'The county has no registration at this address. The name came from map data, so it may be registered at another address or not be in the public data yet.') + (live.pick.county === 'alameda' ? t('Alameda 只公开查出过违规的店。', ' Alameda only publishes places with violations.') : '') : region.nothingFound()}</p>}
        {done && (more || same.length > 60) && <p className={text}>{t('结果太多，只列了一部分。请加上城市或写完整一点。', 'Too many results to list. Add a city or type more of the name.')}</p>}
        {live.down.length > 0 && <p className={text}>{live.error || t('官方网站没有回应', 'The official site did not respond')}{t('：', ': ')}{names(live.down)} <button type="button" onClick={onRetry} className="min-h-9 px-1 text-ink underline underline-offset-4">{t('重试', 'Retry')}</button></p>}
      </div>
    </>
  );
}

/** Search bar at top: a location (address, nearby, ZIP, or map area) plus restaurant name */
export function SearchBar({ ref, text, onText, shops, issues, loading, suggest, onShop, inside, onInside, near, onNear, miles, onMiles, picked, onPicked, onPickOnMap, onDropPin, inMap, onInMap, onHide, official }: Props) {
  const [open, setOpen] = useState(false);
  const [hits, setHits] = useState<AddressHit[]>([]);
  const [note, setNote] = useState('');
  const box = useRef<HTMLDivElement>(null);
  /** If user edits input or selects a different option, discard previous results. */
  const run = useRef(0);
  const kind = guess(text);
  const [asked, setAsked] = useState<{ text: string; status: AddressStatus; items: Suggestion[] } | null>(null);
  /** A group opened: multiple stores or stores with the same name at the same address */
  const [group, setGroup] = useState<Extract<Tip, { kind: 'group' }> | null>(null);
  /** Current results fill in as counties return data. */
  const [live, setLive] = useState<Live | null>(null);
  const searching = useRef<AbortController | null>(null);
  const entries = official?.entries;
  /** SEA42, Building 16: matched in the browser */
  const offices = useMemo(() => findOffices(region.offices, text), [text]);
  const here = useMemo(() => new Set(inside?.flatMap((p) => [p.key, ...(p.group?.ids ?? [])])), [inside]);
  const office = inside && offices.list.length === 1 ? offices.list[0]! : null;
  /** What the counties, or map data where a county has no list, have at the building */
  const atOffice = useMemo(() => (office && entries ? mealsFirst(shopsIn(office, entries.filter((e) => !e.shop.sign).map((e) => e.shop))) : []), [office, entries]);
  /** Those the map's list leaves out: without a recent problem in the Bay Area, not inspected for over a year in Seattle */
  const older = useMemo(() => atOffice.filter((s) => !here.has(s.id)), [atOffice, here]);
  // Type only in browser for comparison; no requests sent
  const guesses = useMemo(() => {
    if (!official || !open || kind === 'empty' || kind === 'zip') return [];
    const listed = new Set(shops.slice(0, 5).map((s) => s.key));
    const known = new Set([...here, ...older.map((s) => s.id).filter(Boolean)]);
    return suggestShops(official.entries, text, official.center()).filter((x) => (x.kind === 'group' ? !x.shops.every((s) => known.has(s.id)) : !listed.has(x.shop.id) && !known.has(x.shop.id)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries, text, open, kind, shops, here, older]);
  const officeSpot = useMemo(() => officeLeads(offices, text, [...shops.filter((s) => !here.has(s.key)).map((s) => s.name), ...(offices.loose ? guesses.map((x) => (x.kind === 'shop' ? x.shop.name : x.title)) : [])]), [offices, text, shops, here, guesses]);
  const officeFirst = officeSpot === 'first';
  /** Behind the shops, a building whose name is only similar takes little room. */
  const brief = !!offices.loose && !officeFirst;
  // Recognized store names like '7 Leaves' don't need to be queried as addresses with Esri.
  const isName = guesses.some((x) => (x.kind === 'shop' ? !x.shop.address.startsWith(text.trim().split(' ')[0]!) : x.by === 'name'));
  const asking = open && suggest && !note && !hits.length && !live && !group && !isName && wantsSuggest(text, shops);
  const tips = asking && asked?.text === text ? asked.items : [];
  // Pause before asking. When editing text or closing the menu, cancel old requests and prevent
  // selecting the previous address.
  useEffect(() => {
    if (!asking) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const done = (status: AddressStatus, items: Suggestion[]) => {
        if (!controller.signal.aborted) setAsked({ text, status, items });
      };
      suggestAddress(text.trim(), controller.signal).then((r) => done(r.status, r.items), () => done('unavailable', []));
    }, 300);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [text, asking]);

  /** County has no Chinese name; Chinese is only used for browser comparison. */
  const chinese = kind === 'name' && hasCjk(text);
  const alsoCalled = useMemo(() => (live && !live.pick && entries ? signs(entries, live.text, official!.center()) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [live?.text, live?.pick, entries]);
  const half = kind === 'address' && halfTyped(text);
  /** Tips while typing. No findings until officially inspected. */
  const hint = official && chinese ? (guesses.length || offices.list.length || live || group || official.loaded === 'loading' || text.trim().length < 2 ? '' : t('没有找到这个中文名。县里只登记英文名，可以先在地图上找到英文名或地址，再回来搜。', 'No match for this name. Counties register names in English letters. Find the English name or address on the map, then search for that.')) : kind !== 'address' || note || hits.length || tips.length || guesses.length || live || (half && shops.length) ? ''
    : asked?.text === text && asked.status !== 'ok' ? (HOSTED ? '' : failed(asked.status))
      : half ? (suggest ? t('继续输入街名，会出现匹配的地址。', 'Keep typing the street to see matching addresses.') : t('请写全门牌号、街名和城市。', 'Enter the street number, street and city.')) : '';

  const reset = () => {
    run.current++;
    setHits([]);
    setNote('');
    setGroup(null);
    setLive(null);
    searching.current?.abort();
  };
  useEffect(() => () => searching.current?.abort(), []);
  const type = (v: string) => {
    reset();
    onText(v);
    setOpen(true);
  };
  const shut = () => {
    setOpen(false);
    if (box.current?.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
  };
  const finish = () => {
    reset();
    onText('');
    shut();
  };
  const go = (n: Near) => {
    onNear(n);
    finish();
  };
  const goTo = ({ label, lat, lng }: AddressHit) => go({ label, lat, lng, miles: Number(miles), me: false });

  const goOffice = (o: Office) => go(nearOffice(o, Number(miles)));

  const addZips = async () => {
    const id = ++run.current;
    const { found } = takeZips(text);
    const zips = await loadZips().catch(() => null);
    if (run.current !== id) return;
    if (!zips) return setNote(t('邮编边界没有加载出来，请检查网络后再试。', 'ZIP boundaries did not load. Check your connection and try again.'));
    const missing = found.filter((z) => !zips.has(z));
    if (missing.length) return setNote(noZip(missing));
    onPicked([...new Set([...picked, ...found])]);
    finish();
  };
  const find = async (tip?: Suggestion) => {
    const id = ++run.current;
    setHits([]);
    setNote(t('正在查这个地址…', 'Looking up this address…'));
    try {
      const r = await findAddress(tip?.text ?? text.trim(), tip?.key);
      if (run.current !== id) return;
      if (r.hits.length === 1) return goTo(r.hits[0]!);
      setHits(r.hits);
      setNote(r.hits.length ? '' : r.status === 'ok' ? t('没有找到这个地址。请写全门牌号、街名和城市，或者改搜邮编。', 'Address not found. Enter the street number, street and city, or search by ZIP code.') : failed(r.status));
    } catch (e) {
      if (run.current === id) setNote((e as Error).message);
    }
  };
  const locate = () => {
    const id = ++run.current;
    setNote(t('正在获取你的位置…', 'Getting your location…'));
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => run.current === id && go({ lat: coords.latitude, lng: coords.longitude, label: '', miles: Number(miles), me: true }),
      () => run.current === id && setNote(t('拿不到你的位置，请在浏览器里允许这个页面使用位置。', 'Your location is not available. Allow this page to use it in your browser.')),
      { timeout: 15_000, maximumAge: 60_000 },
    );
  };
  const openShop = (s: Shop) => {
    official!.onOpen(s);
    shut(); // Keep the query so reopening search shows the other results.
  };
  /** Check officially. Pick: The selected restaurant hasn't got an official ID yet. Need to match it with
   * the county first. */
  const search = (words: string, pick?: Shop) => {
    reset();
    const { signal } = (searching.current = new AbortController());
    const ask = pick ? official!.counties.filter((c) => c.id === pick.county) : official!.counties;
    setLive(newLive(words, ask, pick));
    setTimeout(() => !signal.aborted && setLive((l) => l && { ...l, settled: true }), SETTLE);
    for (const c of ask) {
      findPlaces(words, c.id, pick?.name, signal).then((r) => {
        if (signal.aborted) return;
        const same = pick ? r.items.filter((i) => i.same && !i.closed) : [];
        if (same.length === 1) {
          setLive(null);
          return openShop({ ...foundShops([r]).same[0]!, ...pick!, id: same[0]!.id });
        }
        setLive((l) => l && { ...l, waiting: l.waiting.filter((x) => x.id !== c.id), got: [...l.got, r], down: r.status === 'source_unavailable' ? [...l.down, c] : l.down });
      }, (e: Error) => !signal.aborted && setLive((l) => l && { ...l, waiting: l.waiting.filter((x) => x.id !== c.id), down: [...l.down, c], error: e.message }));
    }
  };
  const choose = (s: Shop) => (s.id ? openShop(s) : search(`${s.address}, ${s.city}`, s));
  const enter = () => {
    if (kind === 'zip') void addZips();
    // A building whose name only looks like the text is for the user to pick.
    else if (offices.list.length === 1 && officeFirst && !offices.loose) goOffice(offices.list[0]!);
    else if (official && chinese) return; // Tip is below; can't look up Chinese in counties
    else if (official && kind !== 'empty' && !shops.length) { if (!half) search(text.trim()); }
    // Enter filters matching restaurant names. Select the address row to geocode instead.
    else if (kind === 'address' && !shops.length) { if (!half) void find(); }
    else shut();
  };

  const keys = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return; // Pinyin not selected yet
    if (e.key === 'Escape') {
      e.preventDefault();
      if (text) type('');
      else shut();
    }
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step || !open || (e.target as HTMLElement).closest('[role=radiogroup], [role=group]')) return;
    e.preventDefault();
    const all = [...box.current!.querySelectorAll<HTMLElement>('input, [data-menu] > button')];
    all[(all.indexOf(document.activeElement as HTMLElement) + step + all.length) % all.length]?.focus();
  };

  const officeRows = !group && !live && officeSpot !== 'hidden' && offices.list.slice(0, brief ? 3 : undefined).map((o) => <Row key={`${o.company} ${o.title}`} icon={<IconBuilding size={20} />} title={<b className="font-semibold">{o.title}</b>} note={[t(`${o.company} 办公楼`, `${o.company} office`), [o.address, o.city].filter(Boolean).join(', '), t('找附近的店', 'find places nearby')].join(' · ')} onClick={() => goOffice(o)} />);
  /** San Mateo County has no list to download, so its cities have no registrations here. */
  const unlisted = !!office && !!entries && !entries.some((e) => e.shop.id && e.shop.city.toLowerCase() === office.city.toLowerCase());
  const insideCount = (inside?.length ?? 0) + older.length;
  const insideRows = !group && !live && !brief && inside && (insideCount ? (
    <div data-menu role="group" aria-label={t('登记在这栋楼里的', 'Registered in this building')} className="mb-1 border-b border-line pb-1">
      <p className="px-3 pt-1 text-[13px] text-muted">{unlisted ? t(`地图数据里在这个地址的 ${insideCount} 家，县里没有公开名单`, `At this address in map data: ${insideCount}. The county publishes no list.`) : office?.shared ? t(`登记在这个地址的 ${insideCount} 家，几栋楼共用`, `Registered at this address, shared by several buildings: ${insideCount}`) : t(`登记在这栋楼里的 ${insideCount} 家`, `Registered in this building: ${insideCount}`)}</p>
      {inside.map((p) => <Row key={p.key} icon={<PlaceMark place={p} small />} title={p.name} note={[p.type && shopTypeName(p.type), p.group ? groupLine(p) : p.summary].filter(Boolean).join(' · ')} onClick={() => { reset(); onInside(p.key); shut(); }} />)}
      {older.slice(0, older.length > MOST ? MOST - 1 : MOST).map((s, i) => <Row key={s.id || i} icon={store} title={officeName(s.name)} note={[readable(s.address), s.last && t(`最近检查 ${byMonth(s.last)}`, `Last inspected ${byMonth(s.last)}`)].filter(Boolean).join(' · ')} onClick={() => choose(s)} />)}
      {older.length > MOST && <Row icon={<IconBuilding size={20} />} title={t(`全部 ${atOffice.length} 家`, `All ${atOffice.length}`)} more onClick={() => setGroup({ kind: 'group', by: 'address', key: 'office', title: officeLabel(office!), city: office!.city, shops: atOffice })} />}
    </div>
  ) : official?.loaded === 'ready' && <p className="px-3 pb-2 text-[13px] text-muted">{unlisted ? t('这个县没有公开登记名单，地图数据里也没有这栋楼里的店。', 'This county publishes no list, and map data shows nothing in this building.') : office?.city === 'Fremont' ? t('Alameda 只公开查出过违规的店，这栋楼里没有。', 'Alameda only publishes places with violations. None is in this building.') : t('没有查到登记在这栋楼里的食堂或店。', 'No cafeteria or shop is registered in this building.')}</p>);
  /** "Building 16" also fits names and addresses with a 16 in them. */
  const found = offices.code && insideCount > 0;
  const others = found ? [] : inside?.length ? shops.filter((s) => !inside.some((p) => p.key === s.key)) : shops;

  const place = near ? nearName(near) : picked.length ? zipText(picked) : inMap ? t('地图范围内', 'Map area') : null;
  const drop = () => {
    if (near) onNear(null);
    else if (picked.length) onPicked([]);
    else onInMap(false);
  };
  return (
    <div ref={box} role="search" className="relative" onKeyDown={keys} onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}>
      <div className="floating glass flex h-12 items-center gap-2 rounded-2xl pr-1.5 pl-5 has-[input:focus]:outline-2 has-[input:focus]:outline-ink">
        <IconSearch size={20} className="mr-1 shrink-0 text-muted" />
        {place && (
          <span className={clsx('inline-flex h-8 shrink-0 items-center rounded-lg bg-sunken pl-3 text-[13px] font-semibold', text ? 'max-w-[34%]' : 'max-w-[46%]')}>
            <span className="truncate">{place}</span>
            <button type="button" aria-label={t(`去掉${place}`, `Remove ${place}`)} onClick={drop} className="inline-flex size-8 shrink-0 items-center justify-center text-muted hover:text-ink"><IconX size={16} /></button>
          </span>
        )}
        <input
          ref={ref}
          value={text}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onChange={(e) => type(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && enter()}
          placeholder={place ? t('再搜店名', 'Name') : official ? t('搜店名、地址或邮编', 'Name, address or ZIP') : t('筛选店名、地址或邮编', 'Name, address or ZIP')}
          aria-label={t('搜店名、地址或邮编', 'Search by name, address or ZIP')}
          autoComplete="off"
          enterKeyHint="search"
          className="h-full min-w-0 flex-1 bg-transparent !outline-none placeholder:text-muted max-md:text-base"
        />
        <span className="flex shrink-0">
          {text && <IconButton label={t('清除', 'Clear')} onClick={finish}><IconX size={20} /></IconButton>}
          <IconButton label={t('隐藏搜索栏', 'Hide search bar')} onClick={onHide}><IconChevronUp size={20} /></IconButton>
        </span>
      </div>
      {open && (
        // Keep focus in the input box when clicking the menu so the menu doesn't close first.
        <div data-menu className="floating fade scroller absolute inset-x-0 top-14 max-h-[60vh] rounded-2xl p-2" onMouseDown={(e) => e.preventDefault()}>
          {kind === 'empty' && (
            <>
              {official && official.history.length > 0 && (
                <div role="group" aria-label={t('最近搜过', 'Recent searches')} data-menu className="mb-1 border-b border-line pb-1">
                  <p className="flex items-center justify-between pl-3 text-[13px] text-muted">{t('最近搜过', 'Recent searches')}<button type="button" onClick={official.onClearHistory} className="min-h-9 rounded-lg px-3 hover:text-ink">{t('清除', 'Clear')}</button></p>
                  {official.history.map((s) => <Row key={s.id} icon={<IconHistory size={20} />} title={readable(s.name)} note={at(s)} onClick={() => openShop(s)} />)}
                </div>
              )}
              <p className="px-3 py-2 text-[13px] text-muted">
                {official ? t(`能搜${region.covered()}官方登记的店${region.rated ? '' : '，不限黄红牌'}。提示在浏览器里匹配，按回车或选了店才会查县网站。`, `Search any registered place in ${region.covered()}${region.rated ? '' : ', not only yellow and red ones'}. Suggestions are matched in your browser. County sites are asked only after you press Enter or pick a place.`) : issues ? t('按店名筛选当前黄红牌名单。', 'Names filter the current yellow and red results.') : t('按店名筛选已导入的餐厅。', 'Names filter your imported places.')}
                {suggest && t('输入街道地址时会向 Esri 请求地址建议。', ' Street addresses are sent to Esri for suggestions as you type.')}
              </p>
              {near && (
                <div className="space-y-2 px-3 pt-1 pb-3">
                  <p className="text-[13px] text-muted">{t('附近范围（英里）', 'Nearby range (miles)')}</p>
                  <Miles value={miles} onChange={onMiles} />
                  <p className="text-[13px] text-muted">{t('拖动地图上的图钉，可以换个地方找。', 'Drag the pin on the map to search somewhere else.')}</p>
                </div>
              )}
              {picked.length > 1 && (
                <div className="flex flex-wrap gap-2 px-3 pt-1 pb-3" role="group" aria-label={t('已选的邮编', 'Selected ZIP codes')}>
                  {picked.map((z) => (
                    <span key={z} className="inline-flex h-8 items-center rounded-lg bg-sunken pl-3 text-[13px] font-semibold">{z}<button type="button" aria-label={t(`去掉 ${z}`, `Remove ${z}`)} onClick={() => onPicked(picked.filter((x) => x !== z))} className="inline-flex size-8 items-center justify-center text-muted hover:text-ink"><IconX size={16} /></button></span>
                  ))}
                </div>
              )}
              {/* Browser only provides location for https or local addresses */}
              {isSecureContext && !near?.me && <Row icon={<IconCurrentLocation size={20} />} title={t('附近', 'Nearby')} note={t('位置只在浏览器里用，不会发给服务器', 'Your location stays in the browser')} onClick={locate} />}
              {!near && <Row icon={<IconMapPinPlus size={20} />} title={t('在地图上放图钉', 'Drop a pin on the map')} note={t('拖到哪里，就找哪里附近的店', 'Finds places near wherever you put it')} onClick={() => { finish(); onDropPin(); }} />}
              {!inMap && <Row icon={<IconMap2 size={20} />} title={t('地图范围内', 'Map area')} note={t('拖动地图，列表跟着变', 'The list follows as you move the map')} onClick={() => { onInMap(true); finish(); }} />}
              <Row icon={<IconMapPin size={20} />} title={picked.length ? t('在地图上加减邮编', 'Edit ZIP codes on the map') : t('在地图上选邮编', 'Pick ZIP codes on the map')} onClick={() => { finish(); onPickOnMap(); }} />
            </>
          )}
          {kind === 'zip' && <Row icon={<IconMapPin size={20} />} title={<b className="font-semibold">{zipText(takeZips(text).found)}</b>} note={picked.length ? t('加到已选的邮编里', 'Add to the selected ZIP codes') : t('只看这个区域里的店', 'Only places in this area')} onClick={() => void addZips()} />}
          {group && (
            <>
              <Row icon={<IconArrowLeft size={20} />} title={<b className="font-semibold">{readable(group.title)}</b>} note={group.by === 'address' ? t(`${readable(group.city)} · 这个地址有 ${group.shops.length} 家`, `${readable(group.city)} · ${group.shops.length} places here`) : t(`${group.shops.length} 个地址，离地图中心近的在前`, `${group.shops.length} addresses, nearest to the map center first`)} onClick={() => setGroup(null)} />
              {group.shops.slice(0, 200).map((s, i) => <Row key={s.id || i} icon={store} title={group.key === 'office' ? officeName(s.name) : readable(s.name)} note={about(s)} onClick={() => choose(s)} />)}
            </>
          )}
          {live && <Found live={live} signs={alsoCalled} onOpen={openShop} onSign={choose} onRetry={() => search(live.text, live.pick)} onByName={(s) => search(`${s.name}, ${s.city}`)} />}
          {officeFirst && officeRows}{officeFirst && insideRows}
          {!group && !live && others.slice(0, guesses.length ? 3 : 5).map((s) => <Row key={s.key} icon={s.members ? <PlaceMark place={s} small /> : <Mark small kind={s.sign ?? s.kind} badge={region.rated ? s.badge : ''} done={!!s.passedOn || s.old} />} title={s.name} note={[s.where, s.passedOn && t('后续已通过', 'Passed later')].filter(Boolean).join(' · ')} onClick={() => { reset(); onShop(s.key); shut(); }} />)}
          {!group && !live && !found && guesses.map((x, i) => (x.kind === 'shop'
            ? <Row key={x.shop.id || i} icon={store} title={readable(x.shop.name)} note={about(x.shop)} onClick={() => choose(x.shop)} />
            : <Row key={x.key} icon={x.by === 'address' ? <IconMapPin size={20} /> : store} title={x.by === 'address' ? readable(x.title) : t(`全部 ${readable(x.title)}`, `All ${readable(x.title)}`)} note={x.by === 'address' ? t(`${readable(x.city)} · 这个地址有 ${x.shops.length} 家`, `${readable(x.city)} · ${x.shops.length} places here`) : t(`${x.shops.length} 个地址`, `${x.shops.length} addresses`)} more onClick={() => setGroup(x)} />))}
          {!officeFirst && officeRows}{!officeFirst && insideRows}
          {official && !group && !live && !half && !chinese && (kind === 'name' || kind === 'address') && <Row icon={<IconSearch size={20} />} title={<>{t('查官方登记：', 'Search official records: ')}<b className="font-semibold">{text.trim()}</b></>} note={t(`现在就问${region.sites()}`, `Asks ${region.sites()} now`)} onClick={() => search(text.trim())} />}
          {!group && !hits.length && tips.map((t) => {
            const [street, ...rest] = t.text.replace(/, USA$/, '').split(', ');
            return <Row key={t.key} icon={<IconMapPin size={20} />} title={street} note={rest.join(', ')} onClick={() => void find(t)} />;
          })}
          {kind === 'address' && !half && !group && !isName && !hits.length && !tips.length && <Row icon={<IconMapSearch size={20} />} title={<>{t('找', 'Places near')} <b className="font-semibold">{text.trim()}</b>{t(' 附近的店', '')}</>} note={suggest ? t('地址会发给美国人口普查局，查不到再问 Esri', 'Sent to the US Census Bureau, then Esri if not found') : t('地址会发给美国人口普查局查坐标', 'Sent to the US Census Bureau to get coordinates')} onClick={() => void find()} />}
          {hits.map((h) => <Row key={`${h.lat},${h.lng}`} icon={<IconMapPin size={20} />} title={`${h.label} ${h.zip}`} onClick={() => goTo(h)} />)}
          {kind === 'name' && !official && !shops.length && <p role="status" className="px-3 py-2 text-sm">
            {loading ? t('正在加载名单…', 'Loading places…') : issues
              ? t('当前黄红牌名单没有匹配的店。未列出不代表没有检查记录。', 'No matches in this list of yellow and red results. Other inspection records may exist.')
              : t('已导入的餐厅中没有匹配的店。', 'No matches in your imported places.')}
          </p>}
          {official && chinese && !group && !live && !offices.list.length && text.trim().length > 1 && (
            <OnGoogle name={text.trim()} note={t('看到英文名或地址后，回来再搜', 'Then search here by its English name or address')} />
          )}
          {hint && !group && <p role="status" className="px-3 py-2 text-[13px] text-muted">{hint}</p>}
          {note && <p role="status" className="px-3 py-2 text-[13px]">{note}</p>}
          {/* Esri requires clear, visible labeling. Address results appear only here, so they're placed here. */}
          {suggest && kind === 'address' && !group && !isName && <p className="px-3 pt-2 pb-1 text-right text-xs text-muted">Powered by <Out href="https://www.esri.com">Esri</Out></p>}
          {official && !group && !live && kind !== 'zip' && official.loaded !== 'ready' && (
            <div role="status" className={STUCK}>
              {official.loaded === 'loading'
                ? <Loading>{kind === 'empty' || chinese ? t('正在下载店名提示…', 'Downloading name suggestions…') : t('正在下载店名提示，还会有更多。也可以直接按回车查官方。', 'Downloading name suggestions, more to come. You can also press Enter to search now.')}</Loading>
                : <p className="px-3 py-2 text-[13px] text-muted">{t('有些店名提示没有下载下来，不影响按回车查官方。', 'Some name suggestions did not download. Pressing Enter still searches official records.')}</p>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
