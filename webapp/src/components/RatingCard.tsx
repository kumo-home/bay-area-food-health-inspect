import type { ReactNode } from 'react';
import { formatDate, label } from '../lib/places';
import { pointsBadge, type RatedFacts, signName, signOf } from '../lib/ratings';
import type { Sign } from '../lib/types';
import { t } from '../lib/lang';
import { FlipHint } from './FlipCard';

const DARK = '#14191e';
/** The county's own sign colors, so the card looks like the sign at the door. The map uses other shades, see
 * map/pins.ts: these are too close to each other for small icons. */
const PAINT: Record<Sign, { card: string; ink?: string }> = {
  excellent: { card: '#068c45' },
  good: { card: '#81c242', ink: DARK },
  okay: { card: '#c0d633', ink: DARK },
  improve: { card: '#bcbdc1', ink: DARK },
  none: { card: 'var(--color-gray-card)' },
};
export const ratingPaint = (f: RatedFacts) => (f.lastResult === 'closure' ? { card: 'var(--color-red-card)' } : PAINT[signOf(f.rating)]);

/** Our own drawing after the county's four faces */
const FACE: Record<Exclude<Sign, 'none'>, ReactNode> = {
  excellent: <><path d="M31 41q5.5-8 11 0M54 41q5.5-8 11 0" /><path d="M28 53h40c0 12-8.5 20-20 20s-20-8-20-20z" fill={DARK} /></>,
  good: <path d="M31 40q5.5-6 11 0M54 40q5.5-6 11 0M29 54c5 12 33 12 38 0" />,
  okay: <><circle cx="36.5" cy="40" r="1.2" /><circle cx="59.5" cy="40" r="1.2" /><path d="M38 60c4 5 16 5 20 0" /></>,
  improve: <><circle cx="36.5" cy="40" r="1.2" /><circle cx="59.5" cy="40" r="1.2" /><path d="M33 61h30" /></>,
};
function Face({ sign, size }: { sign: Sign; size: number }) {
  if (sign === 'none') return null;
  return <svg aria-hidden viewBox="0 0 96 96" width={size} height={size} fill="none" stroke={DARK} strokeWidth={4.8} strokeLinecap="round" strokeLinejoin="round" className="shrink-0"><circle cx="48" cy="48" r="43" fill="#fff" />{FACE[sign]}</svg>;
}

/** Front of the detail card where doors carry a rating: the sign, then the score of the last routine inspection */
export function RatingFront({ facts: f, raw, small }: { facts: RatedFacts; raw: boolean; small: boolean }) {
  const sign = signOf(f.rating);
  const closed = f.lastResult === 'closure';
  const name = closed ? t('关停', 'Closed') : signName(sign);
  const last = t(`${formatDate(f.last)}检查${closed ? '后关停' : label(f.lastResult)}`, `${closed ? 'Closed by inspection' : label(f.lastResult)} on ${formatDate(f.last)}`) + (f.unstated ? t('，原因未公开', ', reason not published') : '');
  const unit = raw ? t('分', 'points') : t('分', '/ 100');
  // Return visits carry no score of their own.
  const from = f.pointsDate && f.pointsDate !== f.last && t(`${formatDate(f.pointsDate)}例行检查`, `Routine, ${formatDate(f.pointsDate)}`);
  if (small) return (
    <div className="flex items-center gap-3">
      {!closed && <Face sign={sign} size={40} />}
      <div className="min-w-0 flex-1"><p className="text-base leading-snug font-semibold">{name}</p><p className="flip-quiet text-[13px]">{last}</p></div>
      {f.points != null && <div className="shrink-0 text-right"><p className="text-xl leading-none font-semibold">{pointsBadge(f.points, raw)}<span className="ml-0.5 text-[13px] font-normal">{unit}</span></p>{from && <p className="flip-quiet mt-1 text-xs">{from}</p>}</div>}
    </div>
  );
  return (
    <>
      <div className="flex items-center justify-between gap-3"><p className="flip-quiet text-[13px]">{closed ? t('最近一次检查', 'Latest inspection') : t('门口评级', 'Rating at the door')}</p><FlipHint>{t('看事件', 'Problems')}</FlipHint></div>
      <div className="mt-auto flex items-end justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          {!closed && <Face sign={sign} size={60} />}
          <div className="min-w-0">
            <p className="text-[26px] leading-[1.1]">{name}</p>
            <p className="flip-quiet mt-1.5 text-[13px]">{last}</p>
          </div>
        </div>
        {f.points != null && <div className="shrink-0 text-right">
          <p className="text-4xl leading-none font-normal">{pointsBadge(f.points, raw)}<span className="flip-quiet ml-1 text-sm">{unit}</span></p>
          {from && <p className="flip-quiet mt-1.5 text-[13px]">{from}</p>}
        </div>}
      </div>
    </>
  );
}

/** Short notes for the detail. The legend has the full version. */
export const ratingNotes = (raw: boolean) => [
  t('评级：县里贴在门口的，看最近几次例行检查。学校和部分超市没有。', 'Rating: posted at the door by the county, based on the last few routine inspections. Schools and some grocery stores have none.'),
  raw ? t('扣分：只看最近一次例行检查，越少越好。', 'Points: from the latest routine inspection only. Fewer is better.')
    : t('分数：100 减去最近一次例行检查的扣分，由本站换算，不能和湾区地图的分数比。', 'Score: 100 minus the penalty points of the latest routine inspection, worked out by this site. Not comparable with the Bay Area map.'),
  t('县里不公开检查员写的内容，公开数据也会漏掉一些关门。', 'The county does not publish what inspectors wrote, and its data leaves out some closures.'),
];

export const scoreNote = () => t('分数由本站换算：100 减去最近一次例行检查扣的分，扣得多会低于 0。它和湾区地图上的分数不是同一套标准，不能放在一起比。', 'The score is this site’s conversion: 100 minus the penalty points of the latest routine inspection, so it can go below 0. It is not on the same scale as the scores on the Bay Area map.');
