import { expect, test } from 'vitest';
import code from '../../../forkcheck-home/public/stats.js?raw';

type Event = { type: string; url: string };

/** Runs the script the homepage and the maps share, on a made-up page. */
function open(href: string, dataset: Record<string, string> = {}) {
  const added: { src?: string; dataset: Record<string, string> }[] = [];
  const window: { vaq?: ArrayLike<unknown>[] } = {};
  const document = {
    documentElement: { dataset },
    createElement: () => ({ dataset: {} }),
    head: { append: (el: (typeof added)[number]) => added.push(el) },
  };
  new Function('window', 'document', 'location', code)(window, document, new URL(href));
  const calls = [...(window.vaq ?? [])].map((args) => Array.from(args));
  return { added, calls };
}

test('counts one view and never sends the restaurant', () => {
  const { added, calls } = open('https://food.cloud-kumo-home.com/seattle/?shop=king:PR1');
  expect(added).toEqual([{ src: '/_vercel/insights/script.js', defer: true, dataset: { disableAutoTrack: '1' } }]);
  expect(calls.map(([name]) => name)).toEqual(['beforeSend', 'pageview']);
  expect(calls[1]![1]).toEqual({ path: '/seattle/' });
  const clean = calls[0]![1] as (event: Event) => Event;
  expect(clean({ type: 'pageview', url: 'https://food.cloud-kumo-home.com/seattle/?shop=king:PR1&county=king#x' }))
    .toEqual({ type: 'pageview', url: 'https://food.cloud-kumo-home.com/seattle/' });
});

test('stays off on local copies, previews and links that are being redirected', () => {
  for (const page of [
    open('http://127.0.0.1:8765/seattle/'),
    open('https://food-health-map-git-x.vercel.app/seattle/'),
    open('https://food.cloud-kumo-home.com/?shop=x', { leaving: '' }),
  ]) expect(page).toEqual({ added: [], calls: [] });
});
