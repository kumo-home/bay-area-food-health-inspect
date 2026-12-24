import { lang, t } from './lang';
import type { Stay, StayRules } from './timeline';
import type { Job, Reply } from './timeline.worker';

/** 开一个后台线程解析，结束或取消后就关掉。取消时抛 AbortError */
export function importStays(files: File[], rules: StayRules, signal: AbortSignal, onFile: (n: number) => void): Promise<Stay[]> {
  return new Promise<Stay[]>((resolve, reject) => {
    signal.throwIfAborted();
    const worker = new Worker(new URL('./timeline.worker.ts', import.meta.url), { type: 'module' });
    const stop = () => { worker.terminate(); reject(signal.reason); };
    const end = () => { worker.terminate(); signal.removeEventListener('abort', stop); };
    signal.addEventListener('abort', stop, { once: true });
    worker.onmessage = ({ data }: MessageEvent<Reply>) => {
      if ('file' in data) return onFile(data.file);
      end();
      if ('stays' in data) resolve(data.stays);
      else reject(new Error(data.badJson ? t('文件不是有效的 JSON。', 'the file is not valid JSON.') : data.error));
    };
    worker.onerror = () => {
      end();
      reject(new Error(t('解析程序没有启动，请刷新页面再试。', 'the file reader did not start. Reload the page and try again.')));
    };
    worker.postMessage({ files, rules, lang: lang() } satisfies Job);
  });
}
