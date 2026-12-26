import { lang, t } from './lang';
import type { SavedList } from './saved';
import type { Stay, StayRules } from './timeline';
import type { Job, Reply } from './timeline.worker';

export type Read = { stays: Stay[] } | { lists: SavedList[] };

/** Start a background thread to parse; decide based on timeline or favorites list. Close when done or
 * canceled. Throw AbortError on cancel. */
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

/** Files dropped. Safari auto-unzips ZIPs, so include folders too. Call immediately in drop
 * event—browser won't show them if delayed. */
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
    // At most 100 at a time, read until empty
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
