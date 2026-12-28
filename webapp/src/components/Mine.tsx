import * as region from '#region';
import { IconListCheck, IconPlayerStop, IconSearch, IconUpload, IconX } from '@tabler/icons-react';
import clsx from 'clsx';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { getVisited } from '../lib/api';
import type { useMine } from '../lib/hooks';
import { lookupFailed, needsLookup } from '../lib/places';
import { droppedFiles, readFiles } from '../lib/import';
import { type SavedList, savedStays } from '../lib/saved';
import type { Loaded } from '../lib/directory';
import type { Meta } from '../lib/types';
import type { Match, Round } from '../lib/use-match';
import { GoogleKey } from './GoogleKey';
import { ListBox, type ListBoxHandle } from './ListBox';
import { MoreMenu } from './MoreMenu';
import { Button, IconButton } from './ui';
import { count, t } from '../lib/lang';

interface Props {
  meta: Meta;
  mine: ReturnType<typeof useMine>;
  match: Match;
  /** Downloaded the restaurant name list? Can't list nearby restaurants without it. */
  loaded: Loaded;
  onReload(): void;
  phone: boolean;
  /** Fills entire panel page; hides list: re-import or provide Google key. Always imports that page until
   * imported. */
  page: MinePage | null;
  onPage(p: MinePage | null): void;
  /** Expanded view becomes too long; on mobile, pull drawer fully to see all */
  onGrow(): void;
  onImported(): void;
}
export type MinePage = 'import' | 'key';

function Progress({ done, total, unit, doing = t('已查', 'Checked'), onStop }: { done: number; total: number; unit: string; doing?: string; onStop?(): void }) {
  return (
    <div className="flex items-center gap-3">
      <div className="min-w-0 flex-1">
        <div className="h-1 overflow-hidden rounded-full bg-sunken"><div className="h-full origin-left bg-ink transition-transform" style={{ transform: `scaleX(${done / total})` }} /></div>
        <p className="mt-1 text-[13px] text-muted">{doing} {done} / {total} {unit}</p>
      </div>
      {onStop && <Button onClick={onStop}><IconPlayerStop size={16} />{t('停止', 'Stop')}</Button>}
    </div>
  );
}

/** Content may extend beyond the panel: full scroll, bottom fades subtly indicating more below */
const Page = ({ children }: { children: ReactNode }) => <div className="scroller fade-end min-h-0 flex-1 px-4">{children}</div>;

const Help = ({ title, onOpen, children }: { title: string; onOpen(): void; children: ReactNode }) => (
  // Only expand one identical entry at a time
  <details name="import-help" className="border-b border-line" onToggle={(e) => { if (e.currentTarget.open) onOpen(); }}>
    <summary className="-mx-2 min-h-11 px-2">{title}</summary>
    <div className="pb-4 pl-3.5 text-[13px]">{children}</div>
  </details>
);

export function Mine({ meta, mine, match, loaded, onReload, phone, page, onPage, onGrow, onImported }: Props) {
  const { stays, naming, imported, results, progress } = mine;
  const [busy, setBusy] = useState('');
  const [over, setOver] = useState(false);
  const [minMinutes, setMinMinutes] = useState(15);
  const [nearWork, setNearWork] = useState(300);
  /** Several lists are saved in favorites. Let users check them first. off means the checkmark is removed. */
  const [lists, setLists] = useState<SavedList[] | null>(null);
  const [off, setOff] = useState<ReadonlySet<number>>(new Set());
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<ListBoxHandle>(null);
  /** File being parsed, can cancel */
  const reading = useRef<AbortController | null>(null);

  /** Job done? Pass result to mine. Return true if there's data. null means user needs to select again. */
  const run = async (text: string, job: () => Promise<boolean | null>) => {
    setBusy(text);
    try {
      const some = await job();
      if (some === null) return;
      onPage(null);
      onImported();
      if (!some) toast(t('没有找到符合条件的餐厅，可以放宽筛选条件再试。', 'No restaurants match. Try looser import filters.'));
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      toast.error(`${t('导入失败：', 'Import failed: ')}${(e as Error).message}`);
    } finally {
      reading.current = null;
      setBusy('');
    }
  };
  const takeLists = (chosen: SavedList[]) => {
    const found = savedStays(chosen);
    setLists(null);
    mine.take(found, chosen.reduce((n, l) => n + l.away, 0));
    return found.length > 0;
  };
  const pick = async (files: File[]) => {
    if (!files.length) return;
    setLists(null);
    await run(t('正在解析…', 'Reading file…'), async () => {
      if (meta.demo) throw new Error(t('演示模式不读取真实文件，请去掉 --demo 再导入。', 'demo mode does not read real files. Remove --demo and import again.'));
      reading.current = new AbortController();
      const read = await readFiles(files, { minMinutes, nearWork }, reading.current.signal, (n) => {
        if (files.length > 1) setBusy(t(`正在解析 ${n}/${files.length}…`, `Reading ${n} of ${files.length}…`));
      });
      if ('stays' in read) {
        mine.take(read.stays);
        return read.stays.length > 0;
      }
      const inside = read.lists.filter((l) => l.places.length);
      if (!inside.length) throw new Error(t(`这些收藏都不在${region.name()}。`, `none of these saved places are in ${region.name()}.`));
      if (inside.length === 1) return takeLists(read.lists);
      setOff(new Set());
      setLists(inside);
      return null;
    });
  };
  const prepared = async () => {
    const r = await getVisited();
    mine.show(r);
    return r.places.length > 0;
  };
  const askGoogle = async (key = '') => {
    onPage(null);
    try {
      const problem = await mine.nameAll(key);
      if (problem === null) return;
      onImported();
      if (problem) {
        toast.error(problem);
        if (key) onPage('key'); // Mostly a key issue, better to stay on that page for editing
      }
      else if (!mine.found()) toast(t('这些地点里没有餐厅，可以放宽筛选条件再试。', 'None of these places is a restaurant. Try looser import filters.'));
    } catch (e) {
      toast.error(`${t('查店名失败：', 'Name lookup failed: ')}${(e as Error).message}`);
    }
  };
  const clear = () => {
    const old = mine.choices;
    mine.forget();
    toast(t('已清除这个浏览器里记的选择。', 'Choices saved in this browser were cleared.'), { action: { label: t('撤销', 'Undo'), onClick: () => mine.restore(old) } });
  };
  // The entire page can hold files; no need to align with a box.
  const open = !imported || page === 'import';
  const take = useRef(pick);
  take.current = pick;
  useEffect(() => {
    if (!open || busy) return;
    const hover = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) setOver(true); };
    const leave = (e: DragEvent) => { if (!e.relatedTarget) setOver(false); };
    const drop = (e: DragEvent) => {
      setOver(false);
      void droppedFiles(e.dataTransfer).then((files) => take.current(files), () => toast.error(t('文件夹没有读出来，请改选里面的文件。', 'The folder could not be read. Choose the files inside it instead.')));
    };
    addEventListener('dragover', hover);
    addEventListener('dragleave', leave);
    addEventListener('drop', drop);
    return () => {
      removeEventListener('dragover', hover);
      removeEventListener('dragleave', leave);
      removeEventListener('drop', drop);
    };
  }, [open, busy]);

  if (open) {
    if (lists) {
      const ticked = lists.filter((_, i) => !off.has(i));
      const total = savedStays(ticked).length;
      const flip = (i: number) => setOff((old) => { const next = new Set(old); if (!next.delete(i)) next.add(i); return next; });
      return (
        <div role="group" aria-labelledby="which-lists" className="flex min-h-0 flex-1 flex-col" style={phone ? { paddingBottom: 'var(--below)' } : undefined}>
          <div className="flex items-baseline justify-between gap-3 px-4 pb-2">
            <h2 id="which-lists" className="font-semibold">{t('要查哪些收藏列表？', 'Which saved lists should be checked?')}</h2>
            {lists.length > 2 && <button type="button" className="shrink-0 text-[13px] text-muted underline underline-offset-4 hover:text-ink" onClick={() => setOff(new Set(ticked.length ? lists.keys() : []))}>{ticked.length ? t('全不选', 'Clear all') : t('全选', 'Select all')}</button>}
          </div>
          <div className="scroller min-h-0 border-y border-line px-4">
            {lists.map((l, i) => (
              <label key={i} className="flex min-h-11 cursor-pointer items-center gap-3 border-b border-line last:border-b-0">
                <input type="checkbox" className="size-4 shrink-0 accent-ink" checked={!off.has(i)} onChange={() => flip(i)} />
                <span className="min-w-0 flex-1 truncate">{l.name}</span>
                <span className="shrink-0 text-[13px] text-muted">{t(`${region.name()} ${l.places.length} 个`, `${l.places.length} in ${region.name()}`)}</span>
              </label>
            ))}
          </div>
          <div className="flex gap-2 px-4 py-3">
            <Button primary className="flex-1" disabled={!total} onClick={() => { takeLists(ticked); onPage(null); onImported(); }}><IconListCheck size={16} />{t(`用这 ${total} 个地点`, `Use ${count(total, 'place')}`)}</Button>
            <Button onClick={() => setLists(null)}>{t('取消', 'Cancel')}</Button>
          </div>
        </div>
      );
    }
    const number = 'w-18 rounded-lg border border-line bg-surface px-2 py-1 text-right';
    const takeout = <a href="https://takeout.google.com/" target="_blank" rel="noreferrer" className="underline underline-offset-4">Google Takeout</a>;
    return (
      <Page>
        <input ref={input} type="file" accept=".json,.zip,.csv,application/json,application/zip,text/csv" multiple hidden onChange={(e) => { void pick([...(e.target.files ?? [])]); e.target.value = ''; }} />
        {imported && (
          <div className="flex items-center gap-3 pb-1">
            <h2 className="flex-1 text-base font-bold">{t('重新导入', 'Import again')}</h2>
            <IconButton label={t('不导入了，回到列表', 'Cancel, back to list')} className="-mr-2" onClick={() => onPage(null)}><IconX size={20} /></IconButton>
          </div>
        )}
        <div className={clsx('text-center transition-colors', phone ? 'pt-2 pb-5' : ['rounded-2xl border-2 border-dashed px-4 pt-6 pb-4', over ? 'border-ink bg-sunken' : 'border-line'])}>
          <div className="flex justify-center gap-2">
            <Button primary className={clsx(phone && 'flex-1')} disabled={!!busy} onClick={() => input.current?.click()}><IconUpload size={16} />{busy || t('导入时间线或收藏列表', 'Import Timeline or saved lists')}</Button>
            {busy && reading.current && <Button onClick={() => reading.current?.abort()}>{t('取消', 'Cancel')}</Button>}
          </div>
          <p className="mt-3 text-balance">{over ? t('松手就开始导入。', 'Drop to start importing.') : t('从 Google 地图导出的文件：时间线是 JSON，收藏列表是 zip 或 CSV。', 'Files exported from Google Maps: JSON for Timeline, zip or CSV for saved lists.') + (phone ? '' : t('也可以拖到页面上。', ' You can also drop them on the page.'))}</p>
          <p className="mt-1 text-[13px] text-balance text-muted">{t('只在这个浏览器里解析，不上传，也不保存。', 'Read only in this browser, never uploaded or saved.')}</p>
          {(meta.demo || meta.local_csv) && <button type="button" className="mt-2 min-h-9 underline underline-offset-4" disabled={!!busy} onClick={() => run(t('正在读取…', 'Loading…'), prepared)}>{meta.demo ? t('载入演示用的足迹', 'Load demo visits') : t('或用已整理好的餐厅表', 'Or use the prepared restaurant list')}</button>}
        </div>
        <div className={clsx('border-line', phone ? 'border-t' : 'mt-2')}>
          <Help title={t('怎么导出收藏列表', 'How to export saved lists')} onOpen={onGrow}>
            <ol className="list-decimal space-y-1 pl-4">
              <li>{t('打开 ', 'Open ')}{takeout}{t('，先点“取消全选”，再只勾“已保存”（Saved）。', ', choose “Deselect all”, then tick only “Saved”.')}</li>
              <li>{t('点下一步，文件类型选 .zip，创建导出。', 'Continue, keep .zip as the file type, and create the export.')}</li>
              <li>{t('等邮件通知后下载，不用解压，直接拿到这里导入。', 'Download it when Google emails you, then import the zip here as it is.')}</li>
            </ol>
            <p className="mt-2 text-muted">{t('里面是你自己建的列表。导入后可以挑要查哪几个。', 'It holds the lists you made. After importing, you can choose which ones to check.')}</p>
          </Help>
          <Help title={t('怎么导出时间线', 'How to export Timeline')} onOpen={onGrow}>
            <p>{t('时间线只存在手机里，要在手机上导出。', 'Timeline is kept on your phone, so export it there.')}</p>
            <ul className="mt-2 list-disc space-y-1 pl-4">
              <li>{t('iPhone：Google 地图 > 头像 > 设置 > 个人内容 > 导出时间线数据。', 'iPhone: Google Maps > your profile picture > Settings > Personal content > Export Timeline data.')}</li>
              <li>{t('Android：手机设置 > 位置信息 > 位置信息服务 > 时间线 > 导出时间线数据。', 'Android: phone Settings > Location > Location services > Timeline > Export Timeline data.')}</li>
            </ul>
            <p className="mt-2 text-muted">{t('不同版本的菜单名会略有不同。', 'Menu names vary a little between versions.')}</p>
          </Help>
          <Help title={t('时间线的筛选条件', 'Timeline filters')} onOpen={onGrow}>
            <div className="space-y-2">
              <label className="flex items-center justify-between">{t('停留至少（分钟）', 'Stayed at least (minutes)')}<input className={number} type="number" min={0} max={600} value={minMinutes} onChange={(e) => setMinMinutes(Number(e.target.value))} /></label>
              <label className="flex items-center justify-between">{t('去掉公司附近（米）', 'Skip near work (meters)')}<input className={number} type="number" min={0} max={5000} value={nearWork} onChange={(e) => setNearWork(Number(e.target.value))} /></label>
            </div>
            <p className="mt-2 text-muted">{t('先改好再导入。', 'Change these before importing.')}</p>
          </Help>
        </div>
      </Page>
    );
  }

  const { places, unresolved } = imported;
  const known = places.map((p) => results.get(p.key));
  const todo = known.filter(needsLookup).length;
  const failed = known.filter(lookupFailed).length;
  const started = todo < places.length;
  const waiting = !places.length && unresolved > 0;
  const { todo: ask, done, none } = match.groups;
  const { saved } = mine;
  const { comparing } = match;
  const ready = loaded !== 'loading' && !comparing;
  /** Mark those with same name (multiple restaurants with same name) and those without registered name
   * duplicates */
  const unclear = saved ? ask.filter(match.promising).length : 0;
  const matched = done.filter((s) => mine.choices[s.id]!.length).length;
  const ignored = done.length - matched;
  const total = stays.current.length;
  const link = 'underline underline-offset-4 hover:text-ink';
  // Who gets sent the info and who's responsible for the budget—decide first, then check.
  if (page === 'key') return (
    <Page>
      {!meta.has_key ? <GoogleKey places={unresolved} onAsk={(key) => void askGoogle(key)} onCancel={() => onPage(null)} /> : (
        <div className="space-y-3">
          <p>{t('会把地点编号（place ID）发给 Google Places，并占用你的 API 额度。', 'Place IDs are sent to Google Places and use your API quota.')}</p>
          <div className="flex gap-2">
            <Button onClick={() => onPage(null)}>{t('取消', 'Cancel')}</Button>
            <Button primary className="flex-1" onClick={() => void askGoogle()}>{t(`查 ${unresolved} 个地点`, `Look up ${count(unresolved, 'place')}`)}</Button>
          </div>
        </div>
      )}
    </Page>
  );

  /** The closed box travels to the picking page and opens there */
  const pickIn = (which: Round) => {
    box.current?.handOver();
    match.open(which);
  };
  /** What was imported and how much of it matched. The numbers are links into that group. */
  const jump = (which: 'done' | 'none', text: string) => <button type="button" className={link} onClick={() => pickIn(which)}>{text}</button>;
  const facts = [
    done.length > 0 && jump('done', saved ? t(`对上 ${matched} 家`, `${matched} matched`) + (ignored ? t(`、忽略 ${ignored} 个`, `, ${ignored} ignored`) : '') : t(`已确认 ${done.length} 个`, `${done.length} confirmed`)),
    ready && none.length > 0 && jump('none', saved ? t(`没找到 ${none.length} 家`, `${none.length} not found`) : t(`附近没有店的 ${none.length} 个`, `${none.length} with nothing nearby`)),
    unclear > 0 && t(`要选 ${unclear} 家`, `${unclear} to pick`),
    saved && ask.length > unclear && t(`没对上 ${ask.length - unclear} 家`, `${ask.length - unclear} unmatched`),
    mine.away > 0 && t(`${mine.away} 个不在${region.name()}`, `${mine.away} outside ${region.name()}`),
  ].filter(Boolean);
  const menu = [
    { text: t('重新导入', 'Import again'), onClick: () => onPage('import') },
    ...(!saved && unresolved > 0 && !naming && !meta.demo ? [{ text: t('用 Google 查店名', 'Look up names with Google'), onClick: () => onPage('key') }] : []),
    ...(total > 0 && Object.keys(mine.choices).length > 0 ? [{ text: t('清除我的选择', 'Clear my choices'), onClick: clear }] : []),
  ];
  const summary = (
    <div className="flex items-center gap-3 text-[13px] text-muted">
      {total > 0 && ready && (
        <button type="button" disabled={!ask.length && !done.length} aria-label={t(`打开我的列表，${match.box.length} 家`, `Open my list, ${count(match.box.length, 'place')}`)} title={t('打开我的列表', 'Open my list')} className="shrink-0 rounded-lg" onClick={() => pickIn(done.length ? 'done' : 'todo')}>
          <ListBox ref={box} open={false} count={match.box.length} />
        </button>
      )}
      <p role="status" className="min-w-0 flex-1 max-md:leading-6">
        {!total ? t('用的是已整理好的餐厅表。', 'Using the prepared restaurant list.')
          : <>{saved ? t(`收藏里有 ${total + mine.away} 个地点`, `${count(total + mine.away, 'saved place')}`) : t(`时间线里有 ${total} 个地点`, `${count(total, 'Timeline stop')}`)}{facts.map((f, i) => <span key={i}>{i ? t('，', ', ') : t('：', ': ')}<span className="whitespace-nowrap">{f}</span></span>)}{t('。', '.')}</>}
      </p>
      {menu.length > 1 ? <MoreMenu items={menu} /> : <button type="button" className={`shrink-0 ${link}`} onClick={menu[0]!.onClick}>{menu[0]!.text}</button>}
    </div>
  );

  /** Select a restaurant from nearby listings. No Google needed. Primary step when no restaurants are
   * available. */
  const pickText = saved ? unclear ? waiting ? t(`选一下这 ${unclear} 家`, `Pick the right ${unclear === 1 ? 'one' : unclear}`) : t(`选另外 ${unclear} 家`, `Pick ${unclear} more`) : t(`看没对上的 ${ask.length} 家`, `See ${ask.length} unmatched`)
    : done.length ? t('继续挑店', 'Pick more') : t('挑出我去过的店', 'Pick places I visited');
  const confirm = unresolved > 0 && ready && ask.length > 0 && <Button primary={waiting} className="flex-1" onClick={() => pickIn('todo')}><IconListCheck size={16} />{pickText}</Button>;
  const getting = unresolved > 0 && !ready && (comparing ? <Progress {...comparing} doing={t('正在比对店名', 'Matching names')} unit="" /> : <p className="text-[13px] text-muted">{t('正在下载各县的店名表…', 'Loading county place lists…')}</p>);
  const check = !waiting && todo > 0 && (
    <Button primary className="flex-1" onClick={() => void mine.lookupAll(places)}><IconSearch size={16} />{!started ? t(`查这 ${todo} 家的检查`, `Check ${count(todo, 'place')}`) : failed === todo ? t(`重试没查成的 ${todo} 家`, `Retry ${todo} failed`) : t(`查剩下的 ${todo} 家`, `Check ${todo} more`)}</Button>
  );
  const small = 'text-[13px] text-muted';
  const body = (
    <>
      {summary}
      {waiting && !saved && !naming && <p>{t('里面没有店名，请点出你去过的店。可以先只看最近几个月的，不用全部看完。', 'Timeline has no names, so tap the places you visited. You can start with the last few months and stop any time.')}</p>}
      {naming ? <Progress {...naming} unit={t('个地点', 'places')} onStop={mine.stopNaming} />
        : progress ? <Progress {...progress} unit={t('家', 'restaurants')} onStop={mine.stop} />
        : <>
          {getting}
          {(check || confirm) && <div className="flex flex-wrap gap-2">{check}{confirm}</div>}
          {check && !started && <p className={small}>{saved ? t('店名和地址会发给对应县的官方接口。', 'Names and addresses are sent to each county’s official service.') : t('店名和地址会发给对应县的官方接口，不含到访时间。', 'Names and addresses, without visit times, are sent to each county’s official service.')}</p>}
          {waiting && !saved && ready && (ask.length ? <p className={small}>{t('选择只记在这个浏览器里，不经过 Google。', 'Choices stay in this browser and Google is not involved.')}</p> : <p className="text-muted">{t('剩下的地点附近都没有登记的餐饮店。', 'None of the remaining stops has a registered food place nearby.')}</p>)}
        </>}
      {unresolved > 0 && loaded === 'missing' && <p className={small}>{t('有的县的店名表没有取到，那里的店会缺。', 'Some county lists did not load, so places there are missing.')} <button type="button" className={link} onClick={onReload}>{t('重试', 'Retry')}</button></p>}
    </>
  );
  // When no stores are available, show nothing below, leave the block blank.
  return waiting ? <Page><div className="space-y-3">{body}</div></Page> : <div className="shrink-0 space-y-3 px-4 pb-2">{body}</div>;
}
