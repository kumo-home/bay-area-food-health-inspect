// Use a client redirect so this page can become a region selector later. CSP requires an external script.
(() => {
  const target = '%BASE%' + location.search + location.hash;
  const root = document.documentElement;
  // Open legacy /?shop=… links directly.
  if (/[?&](shop|county)=/.test(location.search)) {
    root.dataset.leaving = '';
    location.replace(target);
    return;
  }
  // Use the map's useStored settings from src/lib/hooks.ts.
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
    // Replace the history entry so Back skips this page.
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
