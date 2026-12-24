/** 在后台线程里解析时间线，文件再大页面也不会卡住。只在浏览器里运行，不联网 */
import { type Lang, setLang } from './lang';
import { readTimeline, selectStays, type Stay, type StayRules } from './timeline';

export interface Job { files: File[]; rules: StayRules; lang: Lang }
export type Reply = { file: number } | { stays: Stay[] } | { error: string; badJson: boolean };

const send = (r: Reply) => postMessage(r);

addEventListener('message', async ({ data }: MessageEvent<Job>) => {
  setLang(data.lang);
  try {
    send({ stays: selectStays(await readTimeline(data.files, (file) => send({ file })), data.rules) });
  } catch (e) {
    send({ error: (e as Error).message, badJson: e instanceof SyntaxError });
  }
});
