import { IconCopy } from '@tabler/icons-react';
import clsx from 'clsx';
import { Popover } from 'radix-ui';
import { type PointerEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { copyToast } from '../lib/copy';

const HOLD = 450;
/** Tap and hold to initiate drag; movement only counts if distance exceeds a threshold. */
const SLOP = 8;

/**
 * Long-press this text on mobile to reveal a 'Copy' button. Don't copy immediately on tap: iPhone
 * only allows clipboard writes at the moment of tap. Also avoid system text selection—it conflicts
 * with drawer drag.
 */
export function HoldToCopy({ text, label, done, children }: { text: string; label: string; done: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const from = useRef({ x: 0, y: 0 });
  const timer = useRef(0);
  const release = useRef(() => {});
  const cancel = () => clearTimeout(timer.current);
  useEffect(() => () => { clearTimeout(timer.current); release.current(); }, []);

  /** After popup button, don't let drawer move until finger is released. Drawer listens to document, so
   * block it on window. */
  const holdStill = () => {
    const stop = (e: TouchEvent) => { e.stopPropagation(); if (e.cancelable) e.preventDefault(); };
    release.current = () => {
      removeEventListener('touchmove', stop, true);
      removeEventListener('touchend', release.current, true);
      removeEventListener('touchcancel', release.current, true);
    };
    addEventListener('touchmove', stop, { capture: true, passive: false });
    addEventListener('touchend', release.current, true);
    addEventListener('touchcancel', release.current, true);
  };
  const down = (e: PointerEvent) => {
    cancel();
    if (!e.isPrimary || e.button !== 0) return;
    from.current = { x: e.clientX, y: e.clientY };
    const touch = e.pointerType === 'touch';
    timer.current = window.setTimeout(() => {
      if (touch) holdStill();
      setOpen(true);
    }, HOLD);
  };
  const move = (e: PointerEvent) => {
    if (Math.hypot(e.clientX - from.current.x, e.clientY - from.current.y) > SLOP) cancel();
  };
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Anchor asChild>
        <span onPointerDown={down} onPointerMove={move} onPointerUp={cancel} onPointerCancel={cancel} onContextMenu={(e) => e.preventDefault()}
          className={clsx('hold rounded-md box-decoration-clone transition-colors', open && 'bg-sunken')}>{children}</span>
      </Popover.Anchor>
      <Popover.Portal>
        <Popover.Content side="top" align="start" sideOffset={6} collisionPadding={12} aria-label={label} onOpenAutoFocus={(e) => e.preventDefault()} onCloseAutoFocus={(e) => e.preventDefault()} className="floating fade z-50 rounded-xl p-1">
          <Popover.Close className="flex min-h-10 items-center gap-2 rounded-lg px-3 font-semibold active:bg-sunken" onClick={() => copyToast(text, done)}><IconCopy size={18} />{label}</Popover.Close>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
