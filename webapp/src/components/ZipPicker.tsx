import { IconMapPin, IconX } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { takeZips, type Zips } from '../lib/zips';

export const zipText = (picked: string[]) => (picked.length > 2 ? `${picked.length} 个邮编` : `邮编 ${picked.join('、')}`);

interface Props {
  zips: Zips | null;
  picked: string[];
  /** 打开时去加载边界 */
  onOpen(): void;
  onChange(picked: string[]): void;
  onPick(): void;
}

/** 输满五位就加上，也可以到地图上点 */
export function ZipPicker({ zips, picked, onOpen, onChange, onPick }: Props) {
  const [text, setText] = useState('');
  const [missing, setMissing] = useState<string[]>([]);
  useEffect(onOpen, [onOpen]);
  const type = (value: string) => {
    const { found, rest } = takeZips(value);
    setText(rest);
    if (!zips || !found.length) return void setMissing([]);
    setMissing(found.filter((z) => !zips.has(z)));
    const added = found.filter((z) => zips.has(z) && !picked.includes(z));
    if (added.length) onChange([...picked, ...added]);
  };
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <input
          value={text}
          onChange={(e) => type(e.target.value)}
          disabled={!zips}
          inputMode="numeric"
          autoComplete="off"
          placeholder="邮编，如 95014"
          aria-label="按邮编筛选，输满五位就加上"
          className="tnum h-9 min-w-0 flex-1 rounded-lg border border-line bg-surface px-3 text-[13px] placeholder:text-muted max-md:text-base"
        />
        <button type="button" onClick={onPick} className="inline-flex h-9 shrink-0 items-center gap-1 rounded-lg bg-sunken px-3 text-[13px] hover:bg-line"><IconMapPin size={16} />在地图上选</button>
      </div>
      {missing.length > 0 && <p className="text-[13px] text-alarm" role="alert">没有 {missing.join('、')} 的边界。可能不在湾区，或者是信箱专用的邮编。</p>}
      {picked.length > 0 && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="已选的邮编">
          {picked.map((z) => (
            <button key={z} type="button" aria-label={`去掉 ${z}`} onClick={() => onChange(picked.filter((x) => x !== z))} className="tnum inline-flex h-8 items-center gap-1 rounded-full bg-ink pr-2 pl-3 text-[13px] text-surface">{z}<IconX size={16} /></button>
          ))}
          {picked.length > 1 && <button type="button" className="h-8 px-1 text-[13px] text-muted underline underline-offset-4 hover:text-ink" onClick={() => onChange([])}>清空</button>}
        </div>
      )}
    </div>
  );
}
