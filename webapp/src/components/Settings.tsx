import { IconInfoCircle, IconSettings, IconX } from '@tabler/icons-react';
import { Popover } from 'radix-ui';
import { type ReactNode, useId, useState } from 'react';
import type { Theme } from '../map/style';
import { IconButton, Miles, Segmented, Switch } from './ui';
import { type Lang, t } from '../lib/lang';

interface Props {
  /** null 是跟随浏览器 */
  language: Lang | null;
  onLanguage(v: Lang | null): void;
  miles: string;
  onMiles(v: string): void;
  /** null 是跟随系统 */
  theme: Theme | null;
  onTheme(v: Theme | null): void;
  barFirst: boolean;
  onBarFirst(v: boolean): void;
  estimates: boolean;
  onEstimates(v: boolean): void;
}

/** 有 hint 时标题旁放一个 info 图标，点了才展开，免得手机上设置太长 */
function Group({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between text-muted">
        <h3 className="text-[13px]">{title}</h3>
        {hint && <IconButton label={t('语言说明', 'About languages')} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} className="-my-2 -mr-2"><IconInfoCircle size={16} /></IconButton>}
      </div>
      {children}
      {hint && <p id={id} hidden={!open} className="text-[13px] text-muted">{hint}</p>}
    </section>
  );
}

/** 地图右上角的设置：改一次一直有效，都记在浏览器里。只影响眼前名单的条件放在“筛选”里 */
export function Settings({ language, onLanguage, miles, onMiles, theme, onTheme, barFirst, onBarFirst, estimates, onEstimates }: Props) {
  return (
    <Popover.Root>
      <Popover.Trigger aria-label={t('设置', 'Settings')} title={t('设置', 'Settings')} className="float-button flex size-10 items-center justify-center"><IconSettings size={20} /></Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={8} collisionPadding={12} className="floating scroller z-50 max-h-(--radix-popover-content-available-height) w-[min(320px,calc(100vw-24px))] space-y-4 rounded-2xl p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold">{t('设置', 'Settings')}</h2>
            <Popover.Close asChild><IconButton label={t('关闭', 'Close')} className="-my-1 -mr-2"><IconX size={20} /></IconButton></Popover.Close>
          </div>
          {/* 标题两种语言都写，看不懂当前语言的人也找得到 */}
          <Group title={t('语言 / Language', 'Language / 语言')} hint={t('检查记录的原文只有英文，本站无法提供中文版。需要时请用浏览器或自己的翻译工具翻译。', 'Original inspection records are published in English only. To read them in another language, use your browser or your own translation tool.')}>
            <Segmented small label={t('语言', 'Language')} value={language ?? 'auto'} onChange={(v) => onLanguage(v === 'auto' ? null : v)} options={[['auto', t('跟随浏览器', 'Browser')], ['zh', '中文'], ['en', 'English']]} />
          </Group>
          <Group title={t('附近范围（英里）', 'Nearby range (miles)')}><Miles value={miles} onChange={onMiles} /></Group>
          <Group title={t('主题', 'Theme')}>
            <Segmented small label={t('主题', 'Theme')} value={theme ?? 'auto'} onChange={(v) => onTheme(v === 'auto' ? null : v)} options={[['auto', t('跟随系统', 'System')], ['light', t('白天', 'Light')], ['dark', t('夜间', 'Dark')]]} />
          </Group>
          <Group title={t('显示', 'Display')}>
            <Switch checked={barFirst} onChange={onBarFirst}>{t('打开网页时就显示搜索栏', 'Show the search bar on start')}</Switch>
            <Switch checked={estimates} onChange={onEstimates}>{t('显示估算分（≈，非官方）', 'Show estimated scores (≈, unofficial)')}</Switch>
          </Group>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
