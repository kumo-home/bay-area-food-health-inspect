'use strict';
// The language is decided here, before the first paint. Same rule and same saved choice as the maps
// (webapp/src/lib/lang.ts and useLang in hooks.ts): localStorage `lang` holds "zh", "en" or null as JSON.
// Without a choice, any Chinese entry in the browser languages means Chinese and everything else English.
function readLang(){
  try{
    const saved=JSON.parse(localStorage.getItem('lang'));
    if(saved==='zh'||saved==='en')return saved;
  }catch{}
  return navigator.languages.some(l=>/^zh\b/i.test(l))?'zh':'en';
}
const lang=readLang();
/** Both languages side by side, so one is not changed without the other. */
const tr=(zh,en)=>lang==='en'?en:zh;
document.documentElement.lang=tr('zh-Hans','en');

// index.html holds both languages: class="zh" / class="en" for content (style.css hides the other one),
// data-en for a plain text and data-en-<attribute> for attributes. The attributes in the file are Chinese.
function translatePage(){
  if(lang==='en'){
    for(const el of document.querySelectorAll('[data-en]'))el.textContent=el.dataset.en;
    for(const name of ['aria-label','title','placeholder','alt','content','value']){
      for(const el of document.querySelectorAll('[data-en-'+name+']'))el.setAttribute(name,el.getAttribute('data-en-'+name));
    }
  }
  for(const el of document.querySelectorAll(lang==='en'?'.zh':'.en'))el.remove();
}
// "interactive" comes right before the deferred scripts, so they only ever see one language.
document.addEventListener('readystatechange',translatePage,{once:true});

/** Save the choice and draw the page again, at the same place in the same section. */
function switchLang(next){
  try{localStorage.setItem('lang',JSON.stringify(next))}catch{return}
  try{
    const top=scrollY+innerHeight*.3;
    const here=[...document.querySelectorAll('main section[id]')].filter(el=>el.getBoundingClientRect().top+scrollY<=top).pop();
    if(here&&scrollY>0)sessionStorage.setItem('langPlace',JSON.stringify([here.id,here.getBoundingClientRect().top]));
    history.scrollRestoration='manual';
  }catch{}
  location.reload();
}
function restorePlace(){
  if(history.scrollRestoration!=='manual')return;
  let place=null;
  try{place=JSON.parse(sessionStorage.getItem('langPlace'));sessionStorage.removeItem('langPlace')}catch{}
  const section=place&&document.getElementById(place[0]);
  const go=()=>{if(section)scrollTo({top:scrollY+section.getBoundingClientRect().top-place[1],behavior:'instant'})};
  go();
  // Fonts and pictures can still move the page. After that the browser may restore positions itself again.
  window.addEventListener('load',()=>document.fonts.ready.then(()=>requestAnimationFrame(()=>{go();history.scrollRestoration='auto'})),{once:true});
}
// Follow a choice made in another tab, for example in the settings of a map.
const followLang=()=>{if(readLang()!==lang)location.reload()};
window.addEventListener('storage',e=>{if(e.key==='lang')followLang()});
window.addEventListener('pageshow',e=>{if(e.persisted)followLang()});
