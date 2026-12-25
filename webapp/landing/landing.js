// 根目录的提示页。以后有了别的地区，这里可以改成选地区，所以只在网页里跳，不用会被浏览器记住的永久重定向。
// 站点的 CSP 不允许内联脚本，所以单独一个文件。
(() => {
  const target = '%BASE%' + location.search + location.hash;
  const root = document.documentElement;
  // 以前分享出去的 /?shop=… 直接打开那家店
  if (/[?&](shop|county)=/.test(location.search)) {
    root.dataset.leaving = '';
    location.replace(target);
    return;
  }
  // 和地图用同一份设置（src/lib/hooks.ts 的 useStored）
  const saved = (key) => {
    try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
  };
  root.dataset.theme = saved('theme') ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  const zh = (saved('lang') ?? (navigator.languages.some((l) => /^zh\b/i.test(l)) ? 'zh' : 'en')) === 'zh';
  root.lang = zh ? 'zh-Hans' : 'en';
  if (!zh) document.title = 'Restaurant health inspection map';

  addEventListener('DOMContentLoaded', () => {
    const at = (id) => document.getElementById(id);
    const address = location.host + '%BASE%'.replace(/\/$/, '');
    let left = 3;
    const tell = () => {
      at('note').textContent = zh ? `新地址是 ${address}，${left} 秒后自动打开。` : `It is now at ${address}. Opening in ${left} s.`;
    };
    at('title').textContent = zh ? '湾区地图搬到了新地址' : 'The Bay Area map has moved';
    at('go').textContent = zh ? '现在打开' : 'Open now';
    at('go').href = target;
    // 用 replace，在地图里按返回不会又回到这一页
    at('go').addEventListener('click', (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      location.replace(target);
    });
    tell();
    const timer = setInterval(() => {
      left -= 1;
      if (left > 0) return tell();
      clearInterval(timer);
      location.replace(target);
    }, 1000);
  });
})();
