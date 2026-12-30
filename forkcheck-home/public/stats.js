'use strict';
// Vercel Web Analytics for the homepage and both maps: one page view per opened page, no cookies.
// The live site only, so a local copy or a preview deployment is never counted.
// data-leaving: theme.js is already moving an old link to the map, which counts the visit itself.
if(location.hostname==='food.cloud-kumo-home.com'&&!('leaving' in document.documentElement.dataset)){
  window.va=window.va||function(){(window.vaq=window.vaq||[]).push(arguments)};
  // Send only the path. ?shop= and ?county= say what someone looked at, and that is not for statistics.
  window.va('beforeSend',event=>({...event,url:location.origin+new URL(event.url).pathname}));
  window.va('pageview',{path:location.pathname});
  const script=document.createElement('script');
  script.src='/_vercel/insights/script.js';
  script.defer=true;
  // Opening a restaurant changes the URL. Without this every one would count as another page view.
  script.dataset.disableAutoTrack='1';
  document.head.append(script);
}
