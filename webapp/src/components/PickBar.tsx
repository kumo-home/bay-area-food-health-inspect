import { IconMapPin, IconX } from '@tabler/icons-react';
import { useRef, useState } from 'react';
import { takeZips, type Zips } from '../lib/zips';

interface Props {
  zips: Zips | null;
  picked: string[];
  /** 打开时就把光标放进输入框。手机上会弹出键盘挡住地图，所以不放 */
  focus: boolean;
  /** 输入的邮编：选上，并让地图移过去 */
  onAdd(codes: string[]): void;
  onRemove(code: string): void;
  onDone(): void;
}

/** 在地图上选邮编时的提示条：点地图或直接输入，两种可以混着用 */
export function PickBar({ zips, picked, focus, onAdd, onRemove, onDone }: Props) {
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const input = useRef<HTMLInputElement>(null);

  // 打满五位就选上，不用按回车；也可以一次粘贴几个
  const type = (value: string) => {
    setNote('');
    const { found, rest } = takeZips(value);
    if (!found.length || !zips) return setText(found.length ? found.join(' ') : rest);
    const known = found.filter((z) => zips.has(z));
    const missing = found.filter((z) => !zips.has(z));
    if (known.length) onAdd(known);
    setText(missing.join(' '));
    if (missing.length) {
      setNote(`没有 ${missing.join('、')} 的边界。可能不在湾区，或者是信箱专用的邮编。`);
      requestAnimationFrame(() => input.current?.select());
    }
  };
  const enter = () => {
    if (!text) onDone();
    else if (takeZips(text).found.length) type(text);
    else setNote('邮编是五位数字。');
  };

  return (
    // 和搜索栏同一种外形：一行 48px 高，选了邮编或有提示时再往下长
    <div className="floating glass rounded-2xl has-[input:focus]:outline-2 has-[input:focus]:outline-ink">
      <div className="flex h-12 items-center gap-2 pr-1.5 pl-5">
        <IconMapPin size={20} className="mr-1 shrink-0 text-muted" />
        <input
          ref={input}
          value={text}
          autoFocus={focus}
          onChange={(e) => type(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && enter()}
          placeholder={zips ? '点地图选，或输入邮编' : '正在加载边界…'}
          aria-label="输入邮编"
          aria-describedby="pick-note"
          inputMode="numeric"
          autoComplete="off"
          className="tnum h-full min-w-0 flex-1 bg-transparent !outline-none placeholder:text-muted max-md:text-base"
        />
        <button type="button" onClick={onDone} className="h-9 shrink-0 rounded-xl bg-ink px-4 font-semibold text-surface transition-opacity hover:opacity-88">完成</button>
      </div>
      <p id="pick-note" role="status" className={note ? 'px-5 pb-3 text-[13px]' : 'sr-only'}>{note || (picked.length ? `已选 ${picked.join('、')}` : '')}</p>
      {picked.length > 0 && (
        <div className="scroller flex max-h-[108px] flex-wrap gap-2 px-2 pb-2">
          {picked.map((z) => (
            <span key={z} className="tnum inline-flex h-8 items-center rounded-lg bg-sunken pl-3 text-[13px] font-semibold">
              {z}
              <button type="button" aria-label={`去掉 ${z}`} onClick={() => onRemove(z)} className="inline-flex size-8 items-center justify-center text-muted hover:text-ink"><IconX size={16} /></button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
