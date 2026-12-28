import { lang, t } from './lang';

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const pacific = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' });

/** Use Bay Area calendar dates so browser time zones cannot shift an inspection by one day. */
export function bayToday(now = new Date()): Date {
  const parts = Object.fromEntries(pacific.formatToParts(now).map(({ type, value }) => [type, value]));
  return new Date(Number(parts.year), Number(parts.month) - 1, Number(parts.day), 12);
}

// Building the formatter is much slower; with thousands of dates in history, build it once.
const english = {
  short: new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }),
  full: new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
};

/** null days means no time limit */
export function windowStart(days: number | null, today = bayToday()): string {
  return days === null ? '' : iso(new Date(today.getFullYear(), today.getMonth(), today.getDate() - days + 1));
}

export function formatDate(date: string | null | undefined, today = bayToday()): string {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(date ?? '');
  if (!m) return t('日期不明', 'Date unknown');
  const thisYear = Number(m[1]) === today.getFullYear();
  if (lang() === 'en') return english[thisYear ? 'short' : 'full'].format(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  const day = `${Number(m[2])}月${Number(m[3])}日`;
  return thisYear ? day : `${m[1]}年${day}`;
}

/** Old inspections don't count anymore: might just be missing follow-up checks in public data */
export const isLive = (date: string | null | undefined, today: Date) => (date ?? '') >= windowStart(90, today);
