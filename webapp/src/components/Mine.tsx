import { IconCheck, IconPlayerStop, IconSearch, IconUpload } from '@tabler/icons-react';
import clsx from 'clsx';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { getNames, getVisited, HOSTED } from '../lib/api';
import type { useMine } from '../lib/hooks';
import { lookupFailed, needsLookup } from '../lib/places';
import { readTimeline, selectStays, toResult, unnamed } from '../lib/timeline';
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

function Progress({ done, total, unit, onStop }: { done: number; total: number; unit: string; onStop(): void }) {
  return (
    <div className="flex items-center gap-3">
      <div className="min-w-0 flex-1">
        <div className="h-1 overflow-hidden rounded-full bg-sunken"><div className="h-full origin-left bg-ink transition-transform" style={{ transform: `scaleX(${done / total})` }} /></div>
        <p className="tnum mt-1 text-[13px] text-muted">已查 {done} / {total} {unit}</p>
      </div>
      <Button onClick={onStop}><IconPlayerStop size={16} />停止</Button>
    </div>
  );
}

export function Mine({ meta, mine, problemsOnly, onProblemsOnly, onImported, part }: Props) {
  const { stays, names, naming, imported, results, progress } = mine;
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
      if (!r.places.length && !r.unresolved) toast('没有找到符合条件的餐厅，可以放宽筛选条件再试。');
    } catch (e) {
      toast.error(`导入失败：${e instanceof SyntaxError ? '文件不是有效的 JSON。' : (e as Error).message}`);
    } finally {
      setBusy('');
    }
  };
  const pick = async (files: File[]) => {
    if (!files.length) return;
    await run('正在解析…', async () => {
      if (meta.demo) throw new Error('演示模式不读取真实时间线，请去掉 --demo 再导入。');
      const found = selectStays(await readTimeline(files), { minMinutes, nearWork });
      // 本机版先看自己电脑上查过的店名；网上的版本在点“查店名”之前什么都不发
      const ids = unnamed(found, names.current);
      if (!HOSTED && ids.length) {
        for (const [id, info] of Object.entries((await getNames(ids, false)).names)) names.current.set(id, info);
      }
      stays.current = found;
      return toResult(found, names.current);
    });
  };
  const askGoogle = async () => {
    try {
      const problem = await mine.nameAll();
      if (problem === null) return;
      onImported();
      if (problem) toast.error(problem);
      else if (!toResult(stays.current, names.current).places.length) toast('这些地点里没有餐厅，可以放宽筛选条件再试。');
    } catch (e) {
      toast.error(`查店名失败：${(e as Error).message}`);
    }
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
          <p className="mt-3 text-[13px] text-muted">{over ? '松手就开始导入。' : '选择 Google Maps 导出的 JSON，或把它拖到页面上。'}文件只在这个浏览器里解析，不会上传，也不会保存。</p>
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
  const { places, unresolved } = imported;
  const known = places.map((p) => results.get(p.key));
  const todo = known.filter(needsLookup).length;
  const failed = known.filter(lookupFailed).length;
  const bad = known.filter((h) => h?.status === 'ok' && h.problems).length;
  const started = todo < places.length;
  const waiting = !places.length && unresolved > 0;
  const sent = HOSTED ? '只把地点编号（place ID）经本站服务器发给 Google，不含到访时间和次数。' : '会把地点编号（place ID）发给 Google Places，并占用你的 API 额度。';
  const noKey = HOSTED ? '现在不能查店名，请稍后再试。' : '要查店名，请先在 .env 里填 GOOGLE_MAPS_API_KEY，再重启 server.py。';
  return (
    <div className="space-y-3">
      {part !== 'action' && <div className="flex items-baseline justify-between gap-3">
        <p role="status">{waiting ? <span className="inline-flex items-center gap-1 font-semibold"><IconCheck size={16} />导入成功</span> : <><b className="tnum text-base">{places.length}</b> 家餐厅</>}{started && <>，<b className="tnum">{bad}</b> 家近几次有过黄/红牌</>}</p>
        <button type="button" className="text-[13px] text-muted underline underline-offset-4 hover:text-ink" onClick={() => setAgain(true)}>重新导入</button>
      </div>}
      {/* 店名是第一步：没有店名就不知道哪些是餐厅，所以做成主按钮，手机上也不藏进“更多” */}
      {part !== 'rest' && waiting && !naming && (
        <div>
          <p>{part === 'action' && '导入成功，'}读到 <b className="tnum">{stays.current.length}</b> 个你停留过的地点。时间线里没有店名，查过才知道哪些是餐厅。</p>
          {meta.has_key && <Button primary className="mt-3 w-full" onClick={() => void askGoogle()}><IconSearch size={16} />查 {unresolved} 个地点的店名</Button>}
          <p className="mt-2 text-[13px] text-muted">{meta.has_key ? sent : noKey}</p>
        </div>
      )}
      {part !== 'rest' && naming && <Progress {...naming} unit="个地点" onStop={mine.stopNaming} />}
      {part !== 'rest' && !naming && (progress ? <Progress {...progress} unit="家" onStop={mine.stop} /> : todo > 0 && (
        <div>
          <Button primary className="w-full" onClick={() => void mine.lookupAll(places)}><IconSearch size={16} />{!started ? '查这些店的卫生检查' : failed === todo ? `重试没查成的 ${todo} 家` : `继续查剩下的 ${todo} 家`}</Button>
          <p className="mt-2 text-[13px] text-muted">会把店名、城市和街道地址发给对应县的官方接口，不含你的到访时间。</p>
        </div>
      ))}
      {part !== 'action' && unresolved > 0 && !waiting && !naming && (
        <div className="rounded-xl bg-sunken p-3 text-[13px]">
          <p>还有 {unresolved} 个地点没有店名，不知道是不是餐厅。{meta.has_key ? sent : noKey}</p>
          {meta.has_key && <button type="button" className="mt-2 font-semibold underline underline-offset-4" onClick={() => void askGoogle()}>继续查店名</button>}
        </div>
      )}
      {part !== 'action' && started && <Switch checked={problemsOnly} onChange={onProblemsOnly}>只看有过黄/红牌的</Switch>}
    </div>
  );
}
