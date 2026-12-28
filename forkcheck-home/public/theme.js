'use strict';
// Links from before the maps moved into folders: /?shop=… and /?county=… belong to the Bay Area map.
if(/[?&](shop|county)=/.test(location.search)&&location.protocol!=='file:'){
  document.documentElement.dataset.leaving='';
  location.replace('/sf-bay-area/'+location.search+location.hash);
}
const systemTheme = window.matchMedia('(prefers-color-scheme: dark)');
let appearance = 'auto';
// Shared with the maps (useStored in webapp/src/lib/hooks.ts): JSON, null follows the system.
function readTheme(raw){
  try{const saved=JSON.parse(raw);return ['dark','light'].includes(saved)?saved:'auto'}catch{return 'auto'}
}
try {
  appearance=readTheme(localStorage.getItem('theme'));
} catch {}

function applyTheme(value, persist = true) {
  appearance = value;
  const resolved = value === 'auto' ? systemTheme.matches ? 'dark':'light' : value;
  document.documentElement.dataset.theme=resolved;
  document.querySelector('meta[name=theme-color]').content = resolved === 'dark' ? '#171b20' : '#ffffff';
  if (persist) {
    try { localStorage.setItem('theme',JSON.stringify(value==='auto'?null:value)); } catch {}
  }
  if(window.parent!==window) window.parent.postMessage({theme:resolved},'*');
  window.dispatchEvent(new CustomEvent('appearancechange'));
}
applyTheme(appearance,false);
systemTheme.addEventListener('change',()=>{if(appearance==='auto') applyTheme('auto',false);});
window.addEventListener('storage',e=>{
  if(e.key==='theme') applyTheme(readTheme(e.newValue),false);
});
