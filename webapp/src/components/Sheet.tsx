import { Drawer } from '@base-ui/react/drawer';
import { type CSSProperties, type FocusEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { t } from '../lib/lang';

export type Snap = 'peek' | 'half' | 'full';
const ORDER: Snap[] = ['peek', 'half', 'full'];
export const snapHeight = (s: Snap) => Math.round({ peek: 164, half: innerHeight * 0.52, full: innerHeight - 56 }[s]);

interface Props {
  snap: Snap;
  onSnap(s: Snap): void;
  children: ReactNode;
}

/**
 * 手机上的底部抽屉，手势交给 Base UI 的 Drawer。
 * 没拉满时整个抽屉都能拖；拉满后列表自己滚动，滚到顶再往下拉就收起。
 * 抽屉始终按最高一档排版，换档只移动 transform，拖动时列表不用重排。
 */
export function Sheet({ snap, onSnap, children }: Props) {
  const points = ORDER.map(snapHeight);
  // 放在页面里，不挂到 body，这样搜索栏和提示仍然盖在抽屉上面
  const [root, setRoot] = useState<HTMLElement | null>(null);
  // 刚打开时直接出现在该在的位置，之后换档才滑动
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (!root) return;
    const timer = setTimeout(() => setSettled(true), 100);
    return () => clearTimeout(timer);
  }, [root]);
  /** 从把手上按下的位置；从别处按下是 null */
  const pressed = useRef<number | null>(null);
  const cycle = () => onSnap(snap === 'peek' ? 'half' : snap === 'half' ? 'full' : 'peek');
  /** 用键盘走到屏幕外的那一行时，把抽屉拉满 */
  const reveal = (e: FocusEvent) => {
    if (e.target.matches(':focus-visible') && e.target.getBoundingClientRect().bottom > innerHeight) onSnap('full');
  };
  return (
    <div ref={setRoot} className="contents">
      <Drawer.Root
        open
        modal={false}
        disablePointerDismissal
        snapPoints={points}
        snapPoint={snapHeight(snap)}
        onSnapPointChange={(to, e) => {
          const next = ORDER[points.indexOf(to as number)];
          // 往下甩过了最低一档，库会当成关闭；这个抽屉不能关，停在最低一档
          if (!next) e.cancel();
          onSnap(next ?? 'peek');
        }}
        onOpenChange={(_, e) => {
          e.cancel();
          e.allowPropagation(); // Esc 留给页面，用来关明细
          // 安卓的返回手势会先被抽屉接走，还给浏览器
          if (e.reason === 'close-watcher') history.back();
        }}
      >
        <Drawer.Portal container={root}>
          <Drawer.Viewport className="pointer-events-none absolute inset-0 z-10 overflow-clip">
            <Drawer.Popup
              render={<aside />}
              role="region"
              aria-label={t('列表和明细', 'List and details')}
              initialFocus={false}
              finalFocus={false}
              data-settled={settled || undefined}
              data-full={snap === 'full' || undefined}
              className="sheet floating pointer-events-auto absolute inset-x-0 bottom-0 flex h-[calc(100%-56px)] flex-col rounded-t-2xl pb-[env(safe-area-inset-bottom)] outline-none"
              style={{ '--below': `${snapHeight('full') - snapHeight(snap)}px` } as CSSProperties}
              onFocus={reveal}
              onPointerDownCapture={() => { pressed.current = null; }}
              // 按住鼠标时指针归整个抽屉，点击事件只到这一层
              onClick={(e) => e.detail > 0 && pressed.current !== null && Math.abs(e.clientY - pressed.current) < 5 && cycle()}
            >
              {/* 鼠标不能从 button 上开始拖，所以外面是 div，里面的按钮给键盘和读屏用 */}
              <div
                className="flex h-6 w-full shrink-0 cursor-grab items-center justify-center"
                onPointerDown={(e) => { pressed.current = e.clientY; }}
              >
                <button type="button" aria-label={snap === 'full' ? t('收起面板', 'Collapse panel') : t('展开面板', 'Expand panel')} onClick={(e) => e.detail === 0 && cycle()} className="pointer-events-none h-1.5 w-11 rounded-full bg-line" />
              </div>
              {children}
            </Drawer.Popup>
          </Drawer.Viewport>
        </Drawer.Portal>
      </Drawer.Root>
    </div>
  );
}
