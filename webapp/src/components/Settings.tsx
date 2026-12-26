import { IconInfoCircle, IconSettings } from '@tabler/icons-react';
import { Popover } from 'radix-ui';
import { type ReactNode, useId, useState } from 'react';
import type { Look, Theme } from '../map/style';
import { IconButton, Miles, Segmented, Switch } from './ui';
import { type Lang, t } from '../lib/lang';

/** View the same set of restaurants: by score, or by violations found? */
export type Angle = 'score' | 'event';

interface Props {
  angle: Angle;
  onAngle(v: Angle): void;
  /** null follows the browser */
  language: Lang | null;
  onLanguage(v: Lang | null): void;
  miles: string;
  onMiles(v: string): void;
  /** null follows the system */
  theme: Theme | null;
  onTheme(v: Theme | null): void;
  look: Look;
  onLook(v: Look): void;
  barFirst: boolean;
  onBarFirst(v: boolean): void;
  estimates: boolean;
  onEstimates(v: boolean): void;
}

/** One item per line. Name on the left, options on the right. Show an info icon next to the name if
 * there's a hint; expand only when clicked. */
function Row({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div>
      <div className="grid grid-cols-[84px_minmax(0,1fr)] items-center">
        <div className="flex items-center text-[13px]">
          {title}
          {hint && <IconButton label={t(`${title}说明`, `About ${title.toLowerCase()}`)} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} className="-mx-2 -my-1"><IconInfoCircle size={16} /></IconButton>}
        </div>
        {children}
      </div>
      {hint && <p id={id} hidden={!open} className="pt-1 pb-2 text-[13px] text-muted">{hint}</p>}
    </div>
  );
}

/** Settings in top-right corner: changes stick once and are saved in browser. Filters affect only
 * current list. Click outside or the gear icon to close — no title or close button shown. */
export function Settings({ angle, onAngle, language, onLanguage, miles, onMiles, theme, onTheme, look, onLook, barFirst, onBarFirst, estimates, onEstimates }: Props) {
  const auto = t('自动', 'Auto');
  return (
    <Popover.Root>
      <Popover.Trigger aria-label={t('设置', 'Settings')} title={t('设置', 'Settings')} className="float-button flex size-10 items-center justify-center"><IconSettings size={20} /></Popover.Trigger>
      <Popover.Portal>
        <Popover.Content aria-label={t('设置', 'Settings')} align="end" sideOffset={8} collisionPadding={12} className="floating scroller z-50 max-h-(--radix-popover-content-available-height) w-[min(304px,calc(100vw-24px))] space-y-1 rounded-2xl p-3">
          <Row title={t('视图', 'View')} hint={t('店还是那些店，只是看的角度不同。评分：图标写分数和牌色。事件：图标画查到的是哪类问题，比如蟑螂、污水。', 'Same places, two ways to look at them. Scores: pins show the score and placard color. Events: pins show what was found, such as cockroaches or sewage.')}>
            <Segmented tight label={t('视图', 'View')} value={angle} onChange={onAngle} options={[['score', t('评分', 'Scores')], ['event', t('事件', 'Events')]]} />
          </Row>
          {/* Options are listed in each language so anyone who doesn't understand the current language can still find what they need. */}
          <Row title={t('语言', 'Language')} hint={t('检查记录的原文只有英文，本站无法提供中文版。需要时请用浏览器或自己的翻译工具翻译。', 'Original inspection records are published in English only. To read them in another language, use your browser or your own translation tool.')}>
            <Segmented tight label={t('语言', 'Language')} value={language ?? 'auto'} onChange={(v) => onLanguage(v === 'auto' ? null : v)} options={[['auto', auto], ['zh', '中文'], ['en', 'English']]} />
          </Row>
          <Row title={t('主题', 'Theme')}>
            <Segmented tight label={t('主题', 'Theme')} value={theme ?? 'auto'} onChange={(v) => onTheme(v === 'auto' ? null : v)} options={[['auto', auto], ['light', t('白天', 'Light')], ['dark', t('夜间', 'Dark')]]} />
          </Row>
          <Row title={t('底图', 'Map')}>
            <Segmented tight label={t('底图', 'Map')} value={look} onChange={onLook} options={[['plain', t('简洁', 'Simple')], ['rich', t('丰富', 'Detailed')]]} />
          </Row>
          <Row title={t('附近(英里)', 'Nearby (mi)')}><Miles tight value={miles} onChange={onMiles} /></Row>
          <Switch end checked={barFirst} onChange={onBarFirst}>{t('打开网页时显示搜索栏', 'Show the search bar on start')}</Switch>
          <Switch end checked={estimates} onChange={onEstimates}>{t('显示估算分（≈，非官方）', 'Show estimated scores (≈, unofficial)')}</Switch>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
