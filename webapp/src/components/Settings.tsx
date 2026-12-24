import { IconSettings, IconX } from '@tabler/icons-react';
import { Popover } from 'radix-ui';
import type { ReactNode } from 'react';
import type { Theme } from '../map/style';
import { IconButton, Miles, Segmented, Switch } from './ui';

interface Props {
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

function Group({ title, children }: { title: string; children: ReactNode }) {
  return <section className="space-y-2"><h3 className="text-[13px] text-muted">{title}</h3>{children}</section>;
}

/** 地图右上角的设置：改一次一直有效，都记在浏览器里。只影响眼前名单的条件放在“筛选”里 */
export function Settings({ miles, onMiles, theme, onTheme, barFirst, onBarFirst, estimates, onEstimates }: Props) {
  return (
    <Popover.Root>
      <Popover.Trigger aria-label="设置" title="设置" className="float-button flex size-10 items-center justify-center"><IconSettings size={20} /></Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={8} collisionPadding={12} className="floating scroller z-50 max-h-(--radix-popover-content-available-height) w-[min(320px,calc(100vw-24px))] space-y-4 rounded-2xl p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold">设置</h2>
            <Popover.Close asChild><IconButton label="关闭" className="-my-1 -mr-2"><IconX size={16} /></IconButton></Popover.Close>
          </div>
          <Group title="附近范围（英里）"><Miles value={miles} onChange={onMiles} /></Group>
          <Group title="主题">
            <Segmented small label="主题" value={theme ?? 'auto'} onChange={(v) => onTheme(v === 'auto' ? null : v)} options={[['auto', '跟随系统'], ['light', '白天'], ['dark', '夜间']]} />
          </Group>
          <Group title="显示">
            <Switch checked={barFirst} onChange={onBarFirst}>打开网页时就显示搜索栏</Switch>
            <Switch checked={estimates} onChange={onEstimates}>显示估算分（≈，非官方）</Switch>
          </Group>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
