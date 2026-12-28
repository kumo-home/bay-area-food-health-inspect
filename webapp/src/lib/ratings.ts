import { formatDate, isLive } from './dates';
import { t } from './lang';
import type { Kind, Place, Sign } from './types';

/** From best to worst */
export const SIGNS: Sign[] = ['excellent', 'good', 'okay', 'improve', 'none'];
const NAMES: Record<string, Sign> = { Excellent: 'excellent', Good: 'good', Okay: 'okay', 'Needs To Improve': 'improve' };

/** Anything else, such as "Not Rated", has no rating. */
export const signOf = (rating: string | null | undefined): Sign => NAMES[rating ?? ''] ?? 'none';

export const signName = (sign: Sign) => ({
  excellent: t('优秀', 'Excellent'),
  good: t('良好', 'Good'),
  okay: t('尚可', 'Okay'), // Not 合格, which is the word for a passed inspection
  improve: t('需改进', 'Needs to improve'),
  none: t('没有评级', 'Not rated'),
})[sign];

/** The county counts penalty points from 0 up without a limit, so the score may go below 0. */
export const scoreOf = (points: number) => 100 - points;

/** Short form for icons */
export const pointsBadge = (points: number, raw: boolean) => String(raw ? points && -points : scoreOf(points)).replace('-', '−');

export const pointsText = (points: number, raw: boolean) => (raw ? t(`扣 ${points} 分`, `${points} penalty points`) : t(`${pointsBadge(points, false)} 分`, `Score ${pointsBadge(points, false)}`));

/** A failed or closed visit with 0 points lists no violations: the county did not publish why, and its 0 is
 * not a clean score. Same rule as in server/ratings.py */
export const unstated = (result: Kind, points: number | null | undefined) => (result === 'closure' || result === 'unsatisfactory') && points === 0;

export interface RatedFacts {
  rating: string | null | undefined;
  /** Penalty points of the newest routine inspection. Return visits only check what was wrong before. */
  points: number | null | undefined;
  pointsDate: string | null | undefined;
  last: string | null | undefined;
  lastResult: Kind;
  /** The latest inspection failed or closed the shop without a published reason */
  unstated?: boolean;
}

/** How a shop with a rating looks in score view */
export function ratedLook({ rating, points, pointsDate, last, lastResult, unstated: why }: RatedFacts, raw: boolean, today: Date): Pick<Place, 'kind' | 'sign' | 'rating' | 'alert' | 'badge' | 'score' | 'tag' | 'summary' | 'extra'> {
  const closed = lastResult === 'closure';
  const failed = lastResult === 'unsatisfactory';
  const sign = signOf(rating);
  const score = points == null ? '' : pointsText(points, raw) + (pointsDate === last ? '' : t(`（${formatDate(pointsDate, today)}）`, ` (${formatDate(pointsDate, today)})`));
  return {
    kind: lastResult,
    ...(!closed && { sign }),
    rating: sign,
    alert: failed && isLive(last, today),
    badge: closed || points == null ? '' : pointsBadge(points, raw),
    score: points == null ? undefined : scoreOf(points),
    tag: closed ? t('关停', 'Closed') : signName(sign),
    summary: [last && formatDate(last, today), score].filter(Boolean).join(' · '),
    extra: closed ? why ? t('原因未公开，之后还没有合格记录', 'Reason not published, no pass on record since') : t('之后还没有合格记录', 'No pass on record since')
      : failed ? why ? t('最近一次检查不合格，原因未公开', 'Failed the latest inspection, reason not published') : t('最近一次检查不合格', 'Failed the latest inspection') : '',
  };
}

/** Filter by rating, by a warning, or both. A closed shop counts as a warning. */
export function filterSigns(places: Place[], signs: Sign[], alerts: boolean): Place[] {
  return signs.length || alerts ? places.filter((p) => (!alerts || p.alert || p.kind === 'closure') && (!signs.length || !!p.rating && signs.includes(p.rating))) : places;
}
/** A place with several permits counts once under each rating it has. */
export const signCounts = (places: Place[]) => new Map(SIGNS.map((sign) => [sign, places.filter((p) => (p.shown ? p.shown.some((m) => m.rating === sign) : p.rating === sign)).length]));
