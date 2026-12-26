import { useState } from 'react';
import { cleanKey } from '../lib/google';
import { useStored } from '../lib/hooks';
import { count, t } from '../lib/lang';
import { Button, Out } from './ui';

/** When checking, this page closes. Keys without 'remember' checked are in memory only and disappear on
 * refresh or page close if an error occurs. */
let typed = '';

/** Enter your own Google key to lookup restaurant names */
export function GoogleKey({ places, onAsk, onCancel }: { places: number; onAsk(key: string): void; onCancel(): void }) {
  const [saved, save] = useStored<string | null>('google-key', null);
  const [text, setText] = useState(saved ?? typed);
  const [keep, setKeep] = useState(!!saved);
  const [wrong, setWrong] = useState(false);
  return (
    <form
      className="space-y-3 text-[13px] text-muted"
      onSubmit={(e) => {
        e.preventDefault();
        const key = cleanKey(text);
        setWrong(!key);
        if (!key) return;
        typed = key;
        save(keep ? key : null);
        onAsk(key);
      }}
    >
      <label className="block">
        <span className="text-sm font-semibold text-ink">{t('你的 Google Maps API key', 'Your Google Maps API key')}</span>
        <input type="password" autoComplete="off" spellCheck={false} autoFocus value={text} aria-invalid={wrong} onChange={(e) => { setText(e.target.value); setWrong(false); }} className="mt-1 h-9 w-full rounded-lg border border-line bg-surface px-3 text-ink max-md:text-base" />
      </label>
      {wrong && <p role="alert" className="text-alarm">{t('这不像一个 API key，请检查有没有复制完整。', 'This does not look like an API key. Check that you copied all of it.')}</p>}
      <p>{t(`key 由浏览器直接发给 Google，不经过本站。最多查 ${places} 次，算在你的账单里（目前每月前 5,000 次免费）。`, `Your key goes straight to Google, not through this site. Up to ${count(places, 'request')} on your Google bill (5,000 a month are currently free).`)}</p>
      <label className="flex min-h-8 cursor-pointer items-center gap-2"><input type="checkbox" checked={keep} onChange={(e) => { setKeep(e.target.checked); if (!e.target.checked) save(null); }} className="size-4 accent-ink" />{t('在这个浏览器里记住（公用电脑不要勾）', 'Remember in this browser (not on shared computers)')}</label>
      <div className="flex gap-2 text-sm">
        <Button onClick={() => { typed = ''; onCancel(); }}>{t('取消', 'Cancel')}</Button>
        <Button type="submit" primary className="flex-1" disabled={!text.trim()}>{t(`查 ${places} 个地点`, `Look up ${count(places, 'place')}`)}</Button>
      </div>
      <p>{t(`key 要启用 Places API (New)。建议只允许这个 API，网站限制填 ${location.origin}/*`, `The key needs Places API (New). Limit it to that API and to the website ${location.origin}/*`)} <Out href="https://developers.google.com/maps/documentation/places/web-service/get-api-key">{t('怎么申请', 'How to get a key')}</Out></p>
    </form>
  );
}
