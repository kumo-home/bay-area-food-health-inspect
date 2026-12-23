import { IconPlayerStop, IconSearch, IconUpload } from '@tabler/icons-react';
import clsx from 'clsx';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { getVisited, HOSTED, importTimeline, readTimeline } from '../lib/api';
import type { useMine } from '../lib/hooks';
import { lookupFailed, needsLookup } from '../lib/places';
import type { ImportResult, Meta } from '../lib/types';
import { Button, Switch } from './ui';

interface Props {
  meta: Meta;
  mine: ReturnType<typeof useMine>;
  problemsOnly: boolean;
  onProblemsOnly(v: boolean): void;
  onImported(): void;
  /** 手机上分两处放：action 是列表上方的主要操作，rest 收进“更多” */
  part?: 'action' | 'rest';
}

export function Mine({ meta, mine, problemsOnly, onProblemsOnly, onImported, part }: Props) {
  const { file, imported, results, progress } = mine;
  const [busy, setBusy] = useState('');
  const [over, setOver] = useState(false);
  const [minMinutes, setMinMinutes] = useState(15);
  const [nearWork, setNearWork] = useState(300);
  const [again, setAgain] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const run = async (text: string, job: () => Promise<ImportResult>) => {
    setBusy(text);
    try {
      const r = await job();
      mine.show(r);
      setAgain(false);
      onImported();
      if (r.note) toast(r.note);
      else if (r.resolve_errors) toast.error('Google 返回了错误，剩下的地点没有查完。');
      if (!r.places.length && !r.unresolved) toast('没有找到符合条件的餐厅，可以放宽筛选条件再试。');
    } catch (e) {
      toast.error(`导入失败：${e instanceof SyntaxError ? '文件不是有效的 JSON。' : (e as Error).message}`);
    } finally {
      setBusy('');
    }
  };
  const parse = (resolve: boolean) => run(resolve ? '正在查店名…' : HOSTED ? '正在解析…' : '正在本机解析…', () => importTimeline(file.current!, { minMinutes, nearWork, resolve }));
  const pick = async (files: File[]) => {
    if (!files.length) return;
    try {
      file.current = await readTimeline(files);
    } catch (e) {
      return void toast.error(e instanceof SyntaxError ? '文件不是有效的 JSON。' : (e as Error).message);
    }
    await parse(false);
  };
  // 整个页面都能放文件，不用对准框
  const open = part === 'rest' ? again : !imported || again;
  const take = useRef(pick);
  take.current = pick;
  useEffect(() => {
    if (!open || busy) return;
    const hover = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) setOver(true); };
    const leave = (e: DragEvent) => { if (!e.relatedTarget) setOver(false); };
    const drop = (e: DragEvent) => {
      setOver(false);
      void take.current([...(e.dataTransfer?.files ?? [])]);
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
    const number = 'w-18 rounded-lg border border-line bg-surface px-2 py-1 text-right tnum';
    return (
      <div className="space-y-3">
        <input ref={input} type="file" accept=".json,application/json" multiple hidden onChange={(e) => { void pick([...(e.target.files ?? [])]); e.target.value = ''; }} />
        <div
          className={clsx('rounded-2xl border-2 border-dashed px-4 py-5 text-center transition-colors', over ? 'border-ink bg-sunken' : 'border-line')}
        >
          <Button primary disabled={!!busy} onClick={() => input.current?.click()}><IconUpload size={16} />{busy || '导入时间线'}</Button>
          <p className="mt-3 text-[13px] text-muted">{over ? '松手就开始导入。' : '选择 Google Maps 导出的 JSON，或把它拖到页面上。'}{HOSTED ? '浏览器会先去掉路线和家的位置，只把停留地点和时间发给服务器解析，不会保存。' : '文件只在运行本程序的电脑上处理，不会保存。'}</p>
        </div>
        {(meta.demo || meta.local_csv) && <Button className="w-full" disabled={!!busy} onClick={() => run('正在读取…', getVisited)}>{meta.demo ? '载入演示用的足迹' : '用已整理好的餐厅表'}</Button>}
        <details className="text-[13px]">
          <summary className="cursor-pointer text-muted hover:text-ink">筛选条件</summary>
          <div className="mt-2 space-y-2">
            <label className="flex items-center justify-between">停留至少（分钟）<input className={number} type="number" min={0} max={600} value={minMinutes} onChange={(e) => setMinMinutes(Number(e.target.value))} /></label>
            <label className="flex items-center justify-between">去掉公司附近（米）<input className={number} type="number" min={0} max={5000} value={nearWork} onChange={(e) => setNearWork(Number(e.target.value))} /></label>
          </div>
        </details>
        {again && <Button className="w-full" onClick={() => setAgain(false)}>取消</Button>}
      </div>
    );
  }

  if (!imported) return null;
  const { places, unresolved, has_key } = imported;
  const known = places.map((p) => results.get(p.key));
  const todo = known.filter(needsLookup).length;
  const failed = known.filter(lookupFailed).length;
  const bad = known.filter((h) => h?.status === 'ok' && h.problems).length;
  const started = todo < places.length;
  return (
    <div className="space-y-3">
      {part !== 'action' && <div className="flex items-baseline justify-between gap-3">
        <p role="status"><b className="tnum text-base">{places.length}</b> 家餐厅{started && <>，<b className="tnum">{bad}</b> 家近几次有过黄/红牌</>}</p>
        <button type="button" className="text-[13px] text-muted underline underline-offset-4 hover:text-ink" onClick={() => setAgain(true)}>重新导入</button>
      </div>}
      {part !== 'rest' && (progress ? (
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <div className="h-1 overflow-hidden rounded-full bg-sunken"><div className="h-full origin-left bg-ink transition-transform" style={{ transform: `scaleX(${progress.done / progress.total})` }} /></div>
            <p className="tnum mt-1 text-[13px] text-muted">已查 {progress.done} / {progress.total} 家</p>
          </div>
          <Button onClick={mine.stop}><IconPlayerStop size={16} />停止</Button>
        </div>
      ) : todo > 0 && (
        <div>
          <Button primary className="w-full" onClick={() => void mine.lookupAll(places)}><IconSearch size={16} />{!started ? '查这些店的卫生检查' : failed === todo ? `重试没查成的 ${todo} 家` : `继续查剩下的 ${todo} 家`}</Button>
          <p className="mt-2 text-[13px] text-muted">会把店名、城市和街道地址发给对应县的官方接口，不含你的到访时间。</p>
        </div>
      ))}
      {part !== 'action' && unresolved > 0 && (
        <div className="rounded-xl bg-sunken p-3 text-[13px]">
          <p>还有 {unresolved} 个地点没有店名，不知道是不是餐厅。{has_key ? `查店名会把这些地点的 place ID 发给 Google Places${HOSTED ? '。' : '，并占用你的 API 额度。'}` : HOSTED ? '现在不能查店名。' : '要查店名，请先在 .env 里填 GOOGLE_MAPS_API_KEY。'}</p>
          {has_key && file.current && <button type="button" disabled={!!busy} className="mt-2 font-semibold underline underline-offset-4" onClick={() => void parse(true)}>{busy || '用 Google 查店名'}</button>}
        </div>
      )}
      {part !== 'action' && started && <Switch checked={problemsOnly} onChange={onProblemsOnly}>只看有过黄/红牌的</Switch>}
    </div>
  );
}
