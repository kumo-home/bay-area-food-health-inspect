import { lang, t } from './lang';
import type { SavedList } from './saved';
import type { Stay, StayRules } from './timeline';
import type { Job, Reply } from './timeline.worker';

export type Read = { stays: Stay[] } | { lists: SavedList[] };

/** 开一个后台线程解析，是时间线还是收藏列表看内容决定。结束或取消后就关掉，取消时抛 AbortError */
export function readFiles(files: File[], rules: StayRules, signal: AbortSignal, onFile: (n: number) => void): Promise<Read> {
  return new Promise<Read>((resolve, reject) => {
    signal.throwIfAborted();
    const worker = new Worker(new URL('./timeline.worker.ts', import.meta.url), { type: 'module' });
    const stop = () => { worker.terminate(); reject(signal.reason); };
    const end = () => { worker.terminate(); signal.removeEventListener('abort', stop); };
    signal.addEventListener('abort', stop, { once: true });
    worker.onmessage = ({ data }: MessageEvent<Reply>) => {
      if ('file' in data) return onFile(data.file);
      end();
      if ('stays' in data || 'lists' in data) resolve(data);
      else reject(new Error(data.badJson ? t('文件不是有效的 JSON。', 'the file is not valid JSON.') : data.error));
    };
    worker.onerror = () => {
      end();
      reject(new Error(t('解析程序没有启动，请刷新页面再试。', 'the file reader did not start. Reload the page and try again.')));
    };
    worker.postMessage({ files, rules, lang: lang() } satisfies Job);
  });
}

const WANTED = /\.(json|csv|zip)$/i;
const MAX_FILES = 1000;

/** 拖进来的文件。Safari 下载 zip 后会自动解压，所以文件夹也收。要在 drop 事件里马上调用，晚了浏览器就不给看了 */
export function droppedFiles(data: DataTransfer | null): Promise<File[]> {
  const files = [...(data?.files ?? [])];
  const entries = [...(data?.items ?? [])].map((x) => x.webkitGetAsEntry?.()).filter((x) => !!x);
  if (!entries.some((x) => x.isDirectory)) return Promise.resolve(files);
  const out: File[] = [];
  const walk = async (entry: FileSystemEntry): Promise<void> => {
    if (out.length >= MAX_FILES) return;
    if (entry.isFile) {
      if (WANTED.test(entry.name)) out.push(await new Promise<File>((ok, no) => (entry as FileSystemFileEntry).file(ok, no)));
      return;
    }
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    // 一次最多给 100 个，要读到空为止
    for (;;) {
      const some = await new Promise<FileSystemEntry[]>((ok, no) => reader.readEntries(ok, no));
      if (!some.length) return;
      for (const e of some) await walk(e);
    }
  };
  return (async () => {
    for (const e of entries) await walk(e);
    return out;
  })();
}
