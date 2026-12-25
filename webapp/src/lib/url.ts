import { useEffect, useRef, useState } from 'react';
import { HOSTED } from './api';

/** 网址里只放公开名单的县和店。“我去过的”和搜索词是私人内容，不写进网址，也就不会留在浏览历史里 */
export function readUrl(): { county: string | null; shop: string | null } {
  const q = new URLSearchParams(location.search);
  return { county: q.get('county'), shop: q.get('shop') };
}

/** 地图所在的子路径，见 vite.config.ts。接口不分地区，仍在根目录的 /api */
const BASE = import.meta.env.BASE_URL;

/** 别人打不开 127.0.0.1 和局域网地址，所以本机版复制出来的也是线上的链接 */
const SITE = 'https://food.cloud-kumo-home.com';
export const shareUrl = (id: string, site = HOSTED ? location.origin : SITE) => `${site}${BASE}?shop=${encodeURIComponent(id).replaceAll('%3A', ':')}`;

const inDetail = () => !!(history.state as { detail?: boolean } | null)?.detail;

/** 刷新后还在原来的店；打开明细算一步，按返回键（手机上滑动返回）就关掉它 */
export function useUrl(isPublic: boolean, county: string | null, shop: string | null, onShop: (key: string | null) => void) {
  const [pops, setPops] = useState(0);
  const now = useRef(shop);
  now.current = shop;
  useEffect(() => {
    const pop = () => {
      const next = inDetail() ? readUrl().shop : null;
      // 关掉明细时网址自己退一步，也会走到这里；那时已经选好了，别把刚点出来的小卡片又关掉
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
    if (shop && !inDetail()) {
      // 直接打开带店的网址时，返回要落在列表上
      if (readUrl().shop) history.replaceState(null, '', BASE);
      history.pushState({ detail: true }, '', url);
    } else if (!shop && inDetail()) history.back();
    else history.replaceState(history.state, '', url);
  }, [isPublic, county, shop, pops]);
}
