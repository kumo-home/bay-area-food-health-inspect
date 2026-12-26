import { useEffect, useRef, useState } from 'react';
import { HOSTED } from './api';

/** The URL contains only public county and restaurant lists. "My visits" and search terms are private
 * and not included in URLs, so they don't appear in browsing history. */
export function readUrl(): { county: string | null; shop: string | null } {
  const q = new URLSearchParams(location.search);
  return { county: q.get('county'), shop: q.get('shop') };
}

/** Path under the map, see vite.config.ts. API endpoints are region-agnostic and reside at the root /api */
const BASE = import.meta.env.BASE_URL;

/** Others can't open 127.0.0.1 or LAN addresses, so the local version copies over the same online link. */
const SITE = 'https://food.cloud-kumo-home.com';
export const shareUrl = (id: string, site = HOSTED ? location.origin : SITE) => `${site}${BASE}?shop=${encodeURIComponent(id).replaceAll('%3A', ':')}`;

/** True on the entry added for open details, false once they were closed on the page, otherwise undefined. */
const detailEntry = () => (history.state as { detail?: boolean } | null)?.detail;
const inDetail = () => detailEntry() === true;

/** After refresh, still at the same restaurant; open details, then tap back (swipe up on mobile) to close. */
export function useUrl(isPublic: boolean, county: string | null, shop: string | null, onShop: (key: string | null) => void) {
  const [pops, setPops] = useState(0);
  const now = useRef(shop);
  now.current = shop;
  useEffect(() => {
    const pop = () => {
      const next = inDetail() ? readUrl().shop : null;
      // When details are collapsed, the URL rolls back to this page; once selected, don't collapse the small
      // card again.
      if (next !== now.current) onShop(next);
      setPops((n) => n + 1);
    };
    addEventListener('popstate', pop);
    return () => removeEventListener('popstate', pop);
  }, [onShop]);
  useEffect(() => {
    const q = new URLSearchParams();
    if (isPublic && county) q.set('county', county);
    if (isPublic && shop) q.set('shop', shop);
    const url = q.size ? `${BASE}?${q}` : BASE;
    if (shop && detailEntry() === false) history.replaceState({ detail: true }, '', url);
    else if (shop && !inDetail()) {
      // Directly opening a URL with a store returns it to the list.
      if (readUrl().shop) history.replaceState(null, '', BASE);
      history.pushState({ detail: true }, '', url);
      // Closing on the page keeps the entry for the next restaurant. Calling history.back() here would make
      // the browser visibly go back on every click on the map.
    } else if (!shop && inDetail()) history.replaceState({ detail: false }, '', url);
    else history.replaceState(history.state, '', url);
  }, [isPublic, county, shop, pops]);
}
