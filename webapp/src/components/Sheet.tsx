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
 * Bottom drawer on mobile, gesture handled by Base UI's Drawer. Fully expandable: draggable when not
 * maximized; list scrolls independently when maximized, pulls back to close when scrolled to top.
 * Always renders in highest layout tier; only transforms on tier changes, no re-layout during drag.
 */
export function Sheet({ snap, onSnap, children }: Props) {
  const points = ORDER.map(snapHeight);
  // Place it in the page, not in body, so the search bar and tooltip remain on top of the drawer.
  const [root, setRoot] = useState<HTMLElement | null>(null);
  // Appears instantly in the correct position on load; scrolling happens only after user interaction.
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (!root) return;
    const timer = setTimeout(() => setSettled(true), 100);
    return () => clearTimeout(timer);
  }, [root]);
  /** Press position on handle; null otherwise */
  const pressed = useRef<number | null>(null);
  const cycle = () => onSnap(snap === 'peek' ? 'half' : snap === 'half' ? 'full' : 'peek');
  /** When you tab to the end of the screen, expand the drawer fully */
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
          // Pulling past the lowest tier treats it as closed; this drawer can't be closed, must stay at the
          // lowest tier
          if (!next) e.cancel();
          onSnap(next ?? 'peek');
        }}
        onOpenChange={(_, e) => {
          e.cancel();
          e.allowPropagation(); // Esc closes the detail panel.
          // Android back gesture is intercepted by drawer and returned to browser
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
              // When mouse is held, pointer stays on the entire drawer; click events only trigger at this layer.
              onClick={(e) => e.detail > 0 && pressed.current !== null && Math.abs(e.clientY - pressed.current) < 5 && cycle()}
            >
              {/* Mouse can't start drag from button, so wrap in div for keyboard and screen reader support. */}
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
