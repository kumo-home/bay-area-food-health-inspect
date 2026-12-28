import clsx from 'clsx';
import { useLayoutEffect, useRef, useState } from 'react';
import { eventName, type eventCloud } from '../lib/events';
import { t } from '../lib/lang';
import { EventIcon } from './ui';

type Tags = ReturnType<typeof eventCloud>;

/** Whenever there are multiple inspections with violations, mark it with ×3 */
const Times = ({ n }: { n: number }) => n > 1 && <><span aria-hidden className="text-[13px] leading-4 font-semibold">×{n}</span><span className="sr-only">{t(`，公开记录里查到 ${n} 次`, `, found ${n} times`)}</span></>;

const Past = () => <span className="sr-only">{t('（历史）', ' (past)')}</span>;

/** Columns on the phone card */
const ROW = 8;
/** One row of icons, counts below, so the phone card keeps the height of its front. The inspections below the
 * card list everything; screen readers hear the names here. */
export function ProblemIcons({ tags }: { tags: Tags }) {
  const shown = tags.length > ROW ? tags.slice(0, ROW - 1) : tags;
  const rest = tags.slice(shown.length);
  return (
    <ul className="grid justify-center" style={{ gridTemplateColumns: `repeat(${shown.length + Number(rest.length > 0)}, minmax(0, 44px))` }}>
      {shown.map(({ type, now, times }) => <li key={type} className={clsx('flex flex-col items-center gap-0.5', !now && 'flip-past')}>{type === 'other' ? <span className="text-sm leading-6">{eventName(type)}</span> : <><EventIcon type={type} size={24} thin /><span className="sr-only">{eventName(type)}</span></>}<Times n={times} />{!now && <Past />}</li>)}
      {rest.length > 0 && <li className="flip-past text-center text-sm leading-6"><span aria-hidden>+{rest.length}</span><span className="sr-only">{rest.map((x) => eventName(x.type)).join(t('、', ', '))}</span></li>}
    </ul>
  );
}

/** Problem names on the desktop card. The front sets the card's height, so names that do not fit get smaller
 * first; then the last ones, past and least serious, keep only their icon. */
export function ProblemNames({ tags }: { tags: Tags }) {
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [fit, setFit] = useState({ tight: false, named: tags.length });
  const key = tags.map((x) => `${x.type}${x.now}${x.times}`).join();

  // The panel can be resized: start over at each new size.
  useLayoutEffect(() => {
    const again = () => setFit({ tight: false, named: tags.length });
    again();
    const watch = new ResizeObserver(again);
    watch.observe(box.current!);
    return () => watch.disconnect();
  }, [key]);
  useLayoutEffect(() => {
    if (list.current!.offsetHeight <= box.current!.clientHeight) return;
    if (!fit.tight) setFit({ ...fit, tight: true });
    else if (fit.named > 0) setFit({ ...fit, named: fit.named - 1 });
  }, [fit]);

  const { tight, named } = fit;
  return (
    <div ref={box} className="mt-2 flex min-h-0 flex-1 flex-col justify-end">
      <ul ref={list} className={clsx('flex flex-wrap items-center', tight ? 'gap-x-3.5 gap-y-1.5' : 'gap-x-5 gap-y-2')}>
        {tags.map(({ type, now, times }, n) => (
          <li key={type} className={clsx('inline-flex items-center', tight ? ['gap-1 text-[13px] leading-5', now ? 'font-semibold' : 'flip-past'] : !now ? 'flip-past gap-1.5 text-sm' : n ? 'gap-1.5 text-base' : 'gap-2 text-xl leading-snug font-semibold')}>
            <EventIcon type={type} size={tight || !now ? 16 : n ? 20 : 28} thin />{n < named || type === 'other' ? eventName(type) : <span className="sr-only">{eventName(type)}</span>}<Times n={times} />{!now && <Past />}
          </li>
        ))}
      </ul>
    </div>
  );
}
