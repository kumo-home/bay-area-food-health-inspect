import { IconChevronUp, IconCurrentLocation, IconMap2, IconMapPin, IconMapSearch, IconSearch, IconX } from '@tabler/icons-react';
import clsx from 'clsx';
import { type KeyboardEvent, type ReactNode, type Ref, useEffect, useRef, useState } from 'react';
import { findAddress, HOSTED, suggestAddress } from '../lib/api';
import { guess, halfTyped, type Near, nearName, wantsSuggest } from '../lib/near';
import type { AddressHit, AddressStatus, Place, Suggestion } from '../lib/types';
import { loadZips, noZip, takeZips, zipText } from '../lib/zips';
import { IconButton, Mark, Miles, Out } from './ui';
import { t } from '../lib/lang';

interface Props {
  ref: Ref<HTMLInputElement>;
  text: string;
  onText(v: string): void;
  /** 店名或地址里有这些字的店 */
  shops: Place[];
  issues: boolean;
  loading: boolean;
  /** 服务器能边打边提示地址 */
  suggest: boolean;
  onShop(key: string): void;
  near: Near | null;
  onNear(n: Near | null): void;
  miles: string;
  onMiles(v: string): void;
  picked: string[];
  onPicked(zips: string[]): void;
  onPickOnMap(): void;
  inMap: boolean;
  onInMap(v: boolean): void;
  onHide(): void;
}

function Row({ icon, title, note, onClick }: { icon: ReactNode; title: ReactNode; note?: ReactNode; onClick(): void }) {
  return (
    <button type="button" onClick={onClick} className="flex min-h-12 w-full items-center gap-3 rounded-lg px-3 py-2 text-left -outline-offset-2 hover:bg-sunken">
      <span className="flex w-5 shrink-0 justify-center text-muted">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate">{title}</span>
        {note && <span className="block text-[13px] text-muted">{note}</span>}
      </span>
    </button>
  );
}

const failed = (status: Exclude<AddressStatus, 'ok'>) => ({
  unavailable: t('地址查询暂时连不上，请稍后再试，或者改搜邮编。', 'Address search is not responding. Try again later, or search by ZIP code.'),
  refused: HOSTED ? t('地址查询暂时用不了，请改搜邮编。', 'Address search is not available right now. Try a ZIP code instead.')
    : t('Esri 没有接受这次查询。请检查 .env 里的 ARCGIS_API_KEY、它的 Geocoding 权限，和这个月的额度。', 'Esri refused this request. Check ARCGIS_API_KEY in .env, its Geocoding permission and this month’s quota.'),
})[status];

/** 地图上方的搜索栏：一个地点（地址、附近、邮编或地图范围）加店名 */
export function SearchBar({ ref, text, onText, shops, issues, loading, suggest, onShop, near, onNear, miles, onMiles, picked, onPicked, onPickOnMap, inMap, onInMap, onHide }: Props) {
  const [open, setOpen] = useState(false);
  const [hits, setHits] = useState<AddressHit[]>([]);
  const [note, setNote] = useState('');
  const box = useRef<HTMLDivElement>(null);
  /** 等结果时用户又改了字或选了别的，旧结果就不要了 */
  const run = useRef(0);
  const kind = guess(text);
  const [asked, setAsked] = useState<{ text: string; status: AddressStatus; items: Suggestion[] } | null>(null);
  const asking = open && suggest && !note && !hits.length && wantsSuggest(text, shops);
  const tips = asking && asked?.text === text ? asked.items : [];
  // 停一下才问。改字或关掉菜单时，取消旧请求，也不让人选到上一个地址。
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

  const half = kind === 'address' && halfTyped(text);
  /** 还在打字时的提示。没找到要等真正查过才说 */
  const hint = kind !== 'address' || note || hits.length || tips.length || (half && shops.length) ? ''
    : asked?.text === text && asked.status !== 'ok' ? (HOSTED ? '' : failed(asked.status))
      : half ? (suggest ? t('继续输入街名，会出现匹配的地址。', 'Keep typing the street to see matching addresses.') : t('请写全门牌号、街名和城市。', 'Enter the street number, street and city.')) : '';

  const reset = () => {
    run.current++;
    setHits([]);
    setNote('');
  };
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
  const enter = () => {
    if (kind === 'zip') void addZips();
    // 店里就有这几个字时，回车只筛选；要查地址就点那一行
    else if (kind === 'address' && !shops.length) { if (!half) void find(); }
    else shut();
  };

  const keys = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return; // 拼音还没选字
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
          placeholder={place ? t('再搜店名', 'Name') : t('筛选店名、地址或邮编', 'Name, address or ZIP')}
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
        // 点菜单时焦点留在输入框里，菜单才不会先关掉
        <div data-menu className="floating fade scroller absolute inset-x-0 top-14 max-h-[60vh] rounded-2xl p-2" onMouseDown={(e) => e.preventDefault()}>
          {kind === 'empty' && (
            <>
              <p className="px-3 py-2 text-[13px] text-muted">
                {issues ? t('按店名筛选当前黄红牌名单。', 'Names filter the current yellow and red results.') : t('按店名筛选已导入的餐厅。', 'Names filter your imported places.')}
                {suggest && t('输入街道地址时会向 Esri 请求地址建议。', ' Street addresses are sent to Esri for suggestions as you type.')}
              </p>
              {near && (
                <div className="space-y-2 px-3 pt-1 pb-3">
                  <p className="text-[13px] text-muted">{t('附近范围（英里）', 'Nearby range (miles)')}</p>
                  <Miles value={miles} onChange={onMiles} />
                </div>
              )}
              {picked.length > 1 && (
                <div className="flex flex-wrap gap-2 px-3 pt-1 pb-3" role="group" aria-label={t('已选的邮编', 'Selected ZIP codes')}>
                  {picked.map((z) => (
                    <span key={z} className="inline-flex h-8 items-center rounded-lg bg-sunken pl-3 text-[13px] font-semibold">{z}<button type="button" aria-label={t(`去掉 ${z}`, `Remove ${z}`)} onClick={() => onPicked(picked.filter((x) => x !== z))} className="inline-flex size-8 items-center justify-center text-muted hover:text-ink"><IconX size={16} /></button></span>
                  ))}
                </div>
              )}
              {/* 浏览器只在 https 或本机地址上给位置 */}
              {isSecureContext && !near?.me && <Row icon={<IconCurrentLocation size={20} />} title={t('附近', 'Nearby')} note={t('位置只在浏览器里用，不会发给服务器', 'Your location stays in the browser')} onClick={locate} />}
              {!inMap && <Row icon={<IconMap2 size={20} />} title={t('地图范围内', 'Map area')} note={t('拖动地图，列表跟着变', 'The list follows as you move the map')} onClick={() => { onInMap(true); finish(); }} />}
              <Row icon={<IconMapPin size={20} />} title={picked.length ? t('在地图上加减邮编', 'Edit ZIP codes on the map') : t('在地图上选邮编', 'Pick ZIP codes on the map')} onClick={() => { finish(); onPickOnMap(); }} />
            </>
          )}
          {kind === 'zip' && <Row icon={<IconMapPin size={20} />} title={<b className="font-semibold">{zipText(takeZips(text).found)}</b>} note={picked.length ? t('加到已选的邮编里', 'Add to the selected ZIP codes') : t('只看这个区域里的店', 'Only places in this area')} onClick={() => void addZips()} />}
          {!hits.length && tips.map((t) => {
            const [street, ...rest] = t.text.replace(/, USA$/, '').split(', ');
            return <Row key={t.key} icon={<IconMapPin size={20} />} title={street} note={rest.join(', ')} onClick={() => void find(t)} />;
          })}
          {kind === 'address' && !half && !hits.length && !tips.length && <Row icon={<IconMapSearch size={20} />} title={<>{t('找', 'Places near')} <b className="font-semibold">{text.trim()}</b>{t(' 附近的店', '')}</>} note={suggest ? t('地址会发给美国人口普查局，查不到再问 Esri', 'Sent to the US Census Bureau, then Esri if not found') : t('地址会发给美国人口普查局查坐标', 'Sent to the US Census Bureau to get coordinates')} onClick={() => void find()} />}
          {hits.map((h) => <Row key={`${h.lat},${h.lng}`} icon={<IconMapPin size={20} />} title={`${h.label} ${h.zip}`} onClick={() => goTo(h)} />)}
          {shops.slice(0, 5).map((s) => <Row key={s.key} icon={<Mark small kind={s.kind} done={!!s.passedOn} />} title={s.name} note={[s.where, s.passedOn && t('后续已通过', 'Passed later')].filter(Boolean).join(' · ')} onClick={() => { reset(); onShop(s.key); shut(); }} />)}
          {kind === 'name' && !shops.length && <p role="status" className="px-3 py-2 text-sm">
            {loading ? t('正在加载名单…', 'Loading places…') : issues
              ? t('当前黄红牌名单没有匹配的店。未列出不代表没有检查记录。', 'No matches in this list of yellow and red results. Other inspection records may exist.')
              : t('已导入的餐厅中没有匹配的店。', 'No matches in your imported places.')}
          </p>}
          {hint && <p role="status" className="px-3 py-2 text-[13px] text-muted">{hint}</p>}
          {note && <p role="status" className="px-3 py-2 text-[13px]">{note}</p>}
          {/* Esri 要求标注清楚可见。地址结果只在这里出现，所以放在这里 */}
          {suggest && kind === 'address' && <p className="px-3 pt-2 pb-1 text-right text-xs text-muted">Powered by <Out href="https://www.esri.com">Esri</Out></p>}
        </div>
      )}
    </div>
  );
}
