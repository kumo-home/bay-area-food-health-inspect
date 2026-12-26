/** Parses timeline or favorites list in background thread; keeps page responsive even with large files.
 * Runs only in browser, no internet required. */
import { type Lang, setLang } from './lang';
import { readSaved, type SavedList } from './saved';
import { readTimeline, selectStays, type Stay, type StayRules } from './timeline';

export interface Job { files: File[]; rules: StayRules; lang: Lang }
export type Reply = { file: number } | { stays: Stay[] } | { lists: SavedList[] } | { error: string; badJson: boolean };

const send = (r: Reply) => postMessage(r);

addEventListener('message', async ({ data }: MessageEvent<Job>) => {
  setLang(data.lang);
  try {
    const lists = await readSaved(data.files);
    if (lists) return send({ lists });
    send({ stays: selectStays(await readTimeline(data.files, (file) => send({ file })), data.rules) });
  } catch (e) {
    send({ error: (e as Error).message, badJson: e instanceof SyntaxError });
  }
});
