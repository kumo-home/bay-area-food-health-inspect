import { IconMapPin, IconX } from '@tabler/icons-react';
import { useRef, useState } from 'react';
import { noZip, takeZips, type Zips } from '../lib/zips';
import { t } from '../lib/lang';

interface Props {
  zips: Zips | null;
  picked: string[];
  /** Put cursor in input box on load. On mobile, keyboard covers map, so don't do it. */
  focus: boolean;
  /** Enter ZIP code: select it, and pan the map to that location. */
  onAdd(codes: string[]): void;
  onRemove(code: string): void;
  onDone(): void;
}

/** Tooltip when selecting ZIP on map: click the map or type directly — either works */
export function PickBar({ zips, picked, focus, onAdd, onRemove, onDone }: Props) {
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const input = useRef<HTMLInputElement>(null);

  // Select when five digits are filled; no need to press Enter. Paste multiple at once.
  const type = (value: string) => {
    setNote('');
    const { found, rest } = takeZips(value);
    if (!found.length || !zips) return setText(found.length ? found.join(' ') : rest);
    const known = found.filter((z) => zips.has(z));
    const missing = found.filter((z) => !zips.has(z));
    if (known.length) onAdd(known);
    setText(missing.join(' '));
    if (missing.length) {
      setNote(noZip(missing));
      requestAnimationFrame(() => input.current?.select());
    }
  };
  const enter = () => {
    if (!text) onDone();
    else if (takeZips(text).found.length) type(text);
    else setNote(t('邮编是五位数字。', 'A ZIP code has five digits.'));
  };

  return (
    // Same form as the search bar: 48px tall, extends downward only when ZIP code is selected or hint is shown.
    <div className="floating glass rounded-2xl has-[input:focus]:outline-2 has-[input:focus]:outline-ink">
      <div className="flex h-12 items-center gap-2 pr-1.5 pl-5">
        <IconMapPin size={20} className="mr-1 shrink-0 text-muted" />
        <input
          ref={input}
          value={text}
          autoFocus={focus}
          onChange={(e) => type(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && enter()}
          placeholder={zips ? t('点地图选，或输入邮编', 'Tap the map or type a ZIP') : t('正在加载边界…', 'Loading boundaries…')}
          aria-label={t('输入邮编', 'Enter ZIP codes')}
          aria-describedby="pick-note"
          inputMode="numeric"
          autoComplete="off"
          className="h-full min-w-0 flex-1 bg-transparent !outline-none placeholder:text-muted max-md:text-base"
        />
        <button type="button" onClick={onDone} className="h-9 shrink-0 rounded-xl bg-ink px-4 font-semibold text-surface transition-opacity hover:opacity-88">{t('完成', 'Done')}</button>
      </div>
      <p id="pick-note" role="status" className={note ? 'px-5 pb-3 text-[13px]' : 'sr-only'}>{note || (picked.length ? t(`已选 ${picked.join('、')}`, `Selected ${picked.join(', ')}`) : '')}</p>
      {picked.length > 0 && (
        <div className="scroller flex max-h-[108px] flex-wrap gap-2 px-2 pb-2">
          {picked.map((z) => (
            <span key={z} className="inline-flex h-8 items-center rounded-lg bg-sunken pl-3 text-[13px] font-semibold">
              {z}
              <button type="button" aria-label={t(`去掉 ${z}`, `Remove ${z}`)} onClick={() => onRemove(z)} className="inline-flex size-8 items-center justify-center text-muted hover:text-ink"><IconX size={16} /></button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
