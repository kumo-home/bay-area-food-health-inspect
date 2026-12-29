'use strict';

const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => Array.from(root.querySelectorAll(s));
const icon = n=>'<svg class="ico" aria-hidden="true"><use href="#i-'+n+'"/></svg>';
const repo = 'https://github.com/kumo-home/bay-area-food-health-inspect';
const live = 'https://food.cloud-kumo-home.com/sf-bay-area/';
const pdf = code => 'https://stgencep.sccgov.org/sccdineout/INSPECTIONREPORT_' + code + '.pdf';
const seattleLive = 'https://food.cloud-kumo-home.com/seattle/';
// Set to false when the homepage goes online before the Seattle map does.
const seattleReady = true;
const shop = p => p.king ? (seattleReady ? seattleLive+'?shop=king:'+p.id : p.source) : live+'?shop=scc:'+p.id;
const link = (url, label) => '<a href="' + url + '" target="_blank" rel="noopener">' + label + icon('out') + '</a>';
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const playIn = node => {
  if (!reduced.matches) node.animate([{opacity:.4, transform:'translateY(6px)'}, {opacity:1, transform:'translateY(0)'}], {duration:360, easing:'cubic-bezier(.2,.85,.28,1)'});
};

function choose(group, button) {
  $$('button', group).forEach(b => b.setAttribute('aria-pressed', String(b === button)));
  group.moveSelection?.();
}
function menu(show) {
  $('header').classList.toggle('expanded', show);
  $('.menu').setAttribute('aria-expanded', String(show));
}
$('.menu').onclick = e => {
  const open=!$('.expanded');
  menu(open);
  if(open&&!e.detail)$('nav a').focus({preventScroll:true});
};
document.addEventListener('click', e => {
  if (!e.target.closest('.menu')) menu(false);
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && $('.expanded')) { menu(false); $('.menu').focus(); }
});
$('header').onfocusout = e => { if (e.relatedTarget && !$('header').contains(e.relatedTarget)) menu(false); };
const watchScroll = () => $('header').classList.toggle('scrolled', window.scrollY > 12);
window.addEventListener('scroll', watchScroll, {passive:true});
watchScroll();


function setThemeMenu(open) {
  $('#appearance').hidden=!open;
  $('#themeMenu').setAttribute('aria-expanded',String(open));
  if(open) menu(false);
}
function paintTheme() {
  const next=document.documentElement.dataset.theme==='light'?'dark':'light';
  $('#themeToggle').innerHTML=icon(next);
  $('#themeToggle').setAttribute('aria-label',next==='light'?tr('切换到日间主题','Switch to the light theme'):tr('切换到夜间主题','Switch to the dark theme'));
  choose($('#appearance'),$('[data-theme-name="'+appearance+'"]'));
}
window.addEventListener('appearancechange',paintTheme);
paintTheme();
$('#themeToggle').onclick=()=>{applyTheme(document.documentElement.dataset.theme==='light'?'dark':'light');setThemeMenu(false)};
$('#themeMenu').onclick=()=>setThemeMenu($('#appearance').hidden);
$$('[data-theme-name]').forEach(b=>b.onclick=()=>{applyTheme(b.dataset.themeName);setThemeMenu(false);$('#themeMenu').focus()});
document.addEventListener('click',e=>{if(!e.target.closest('.theme')) setThemeMenu(false)});
document.addEventListener('keydown',e=>{
  if(e.key==='Escape' && !$('#appearance').hidden){ setThemeMenu(false); $('#themeMenu').focus(); }
});
// Only annotated phrases from the local snapshot are highlighted. Never rewrite links or attributes.
const phrases=lang==='en'?/skipp(?:ed|ing) the sanitiz\w+ step|past its time limit|still in use at 3:39 PM|weren’t sanitized|didn’t sanitize them|dish sanitizing|had no running water|(?:no|missing) (?:soap|paper towels)(?: (?:and|or) paper towels)?|rins\w+ dishes with (?:just|only) water|touched raw beef|too cool for hot holding|temperature problems?|hot water problem|black and brown mold-like substance|hot holding problem|food cooling|had no time marking|refrigeration temperatures?|source tags|without washing, rinsing, sanitizing and air drying it|ice baths? had (?:completely )?melted|live German cockroach(?:es)?|live cockroach(?:es)?|live roaches|(?:dry )?rodent droppings|flying insects|fruit flies|(?:only )?(?:109–111|107|65|61|60|52|50)°?F|25 points off|completely melted ice baths|lacked soap and paper towels|no time marking|raw beef|raw shrimp|mold.like|not sanitiz\w*/gi
  :/糯米过了标注时间还在用|糯米超过标注的使用时间|糯米超时还在用|3 点 39 分还在用|洗餐具也跳过了消毒|跳过了消毒(?:步骤)?|漏了消毒|餐具没消毒|洗碗消毒|洗手池没有自来水|缺洗手液(?:和纸巾)?|缺纸巾|只用水冲洗餐具|碰完生牛肉又碰了舀溏心蛋的勺柄|碰过生牛肉|蛋也不够热|食物温度(?:问题)?|热水供应问题|供水或热水|黑褐色霉状物|热食保温问题|食品冷却|食物不安全|清洁消毒|洗手卫生|餐具消毒|没有标记时间|冷藏温度问题|保温温度偏低|温控(?:问题)?|生蚝的来源标签|没有按要求完成清洗、冲洗、消毒和风干|冰(?:浴里的冰)?已经(?:融)?化了|活的德国小蠊|活?蟑螂|干?鼠粪|飞虫|果蝇|老鼠或鼠粪|(?:牛奶测到 |燕麦奶测到 |水温最高只有 )?(?:109–111|50|52|60|61|65|107)°?F|扣了 25 分|live (?:cockroaches|cockroach|roaches)|rodent droppings|completely melted ice baths|lacked soap and paper towels|no time marking|raw beef|raw shrimp|mold.like|not sanitiz\w*/gi;
function emphasize(root){
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
  const nodes=[];
  while(walker.nextNode()){
    const node=walker.currentNode;
    if(!node.parentElement.closest('a,summary,mark,button,svg'))nodes.push(node);
  }
  for(const node of nodes){
    const text=node.textContent;
    let from=0;const fragment=document.createDocumentFragment();
    for(const match of text.matchAll(phrases)){
      const mark=document.createElement('mark');mark.className=match[0].length<=10?'issue short':'issue';mark.textContent=match[0];
      fragment.append(text.slice(from,match.index),mark);from=match.index+match[0].length;
    }
    if(from){fragment.append(text.slice(from));node.replaceWith(fragment)}
  }
}
function illustrationTheme(){
  const night=document.documentElement.dataset.theme==='dark';
  for(const img of $$('.waterfront img,#branchList img')){
    const plain=img.getAttribute('src').split('#')[0];
    img.setAttribute('src',plain+(night?'#night':''));
  }
}
window.addEventListener('appearancechange',illustrationTheme);
function reportOnly(p){
  const report=$('#summaryDialog');
  $('#receiptBody').innerHTML='<h3>'+esc(label(p))+'</h3><small>'+esc(p.address)+'</small>'+
    p.visits.map(v=>'<section class="visit"><div class="visitLine"><b>'+date(v)+visitName(v)+'</b>'+badge(v)+'</div><p>'+esc(excerpt(v))+'</p>'+
    (v.quotes?.length?'<details><summary>'+tr('检查原文节选','From the inspector’s report')+' '+icon('chev')+'</summary>'+v.quotes.map(([code,text])=>'<p lang="en">'+esc(String(code))+' · '+esc(text)+'</p>').join('')+'</details>':'')+
    link(pdf(v.ref),tr('官方报告','Official report'))+'</section>').join('');
  emphasize($('#receiptBody'));report.showModal();report.scrollTop=0;
  if(!reduced.matches)report.animate([{transform:'translateY(10px)',opacity:0},{transform:'none',opacity:1}],{duration:280,easing:'ease-out'});
}
$('#summaryDialog').onclick=e=>{if(e.target===e.currentTarget||e.target.closest('button'))e.currentTarget.close()};

const get=id=>records.find(p=>p.id===id);
const GM=get('PR0415489'), MV=get('PR0307317'), ST=get('PR0451496'), DT=get('PR0423653'), RAM=get('PR0303428');
const first=p=>p.visits[0];
const trouble=p=>p.visits.find(v=>v.kind!=='green');
const passed=p=>!!trouble(p)&&first(p).kind==='green';
const labels={red:tr('红牌','Red'),yellow:tr('黄牌','Yellow'),green:tr('绿牌','Green')};
const meaning={red:tr('关停','closed'),yellow:tr('有条件通过','conditional pass'),green:tr('通过','pass')};
const issues={roach:tr('蟑螂','Cockroaches'),rodent:tr('老鼠或鼠粪','Rodents or droppings'),water:tr('供水或热水','Water supply'),food:tr('食物不安全','Unsafe food'),temp:tr('食物温度','Food temperature'),sanitize:tr('清洁消毒','Sanitizing'),hands:tr('洗手卫生','Hand hygiene')};
// The back of a card is one or two lines high, so English uses shorter names there.
const cardNames=lang==='en'?{rodent:'Rodents',water:'Water',temp:'Temperature',hands:'Handwashing'}:{};
const label=p=>(p===DT?tr('鼎泰丰',p.name):p.name)+(p.branch?' · '+p.branch:'');
const shortDate=v=>v.date.slice(5).replace('-','/');
const months='Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
const date=v=>{const [y,m,d]=v.date.split('-');return tr([y,m,d].join('.'),months[m-1]+' '+Number(d)+', '+y)};
const plural=(n,one)=>n+' '+one+(n===1?'':'s');
const comma=tr('，',', ');
const gap=tr('　',' · ');
const scoreText=v=>v.score!=null?tr(' '+v.score+' 分',' '+v.score):'';
const visitName=v=>v.follow?tr(' 复查',' follow-up'):tr(' 例行检查',' routine visit');
const excerpt=v=>v.note||(v.count? tr('报告列出 '+v.count+' 项违规，详见县政府原始记录。','The report lists '+plural(v.count,'violation')+'. See the county’s own record for details.'):tr('这次检查没有列出违规。','No violations listed at this visit.'));
const esc=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const badge=v=>'<span class="tag '+v.kind+'">'+labels[v.kind]+scoreText(v)+'</span>';
const shopButton=(p,text)=>'<button class="recordLink" data-open="'+p.id+'">'+text+icon('right')+'</button>';
const week=records.filter(p=>p.visits.some(v=>v.kind!=='green'&&v.date>='2026-12-20')).sort((p,q)=>trouble(q).date.localeCompare(trouble(p).date)||trouble(p).kind.localeCompare(trouble(q).kind));
const weekEvents=p=>p.visits.filter(v=>v.date>='2026-12-20'&&v.kind!=='green');
const issueList=types=>types.map(t=>'<mark class="issue">'+issues[t]+'</mark>').join(tr('、',', '));
const cats=p=>[...new Set(weekEvents(p).flatMap(v=>v.types))];
// Keep the 90-day window anchored to the last day of this offline snapshot.
const snapshot='2026-12-26';
const liveSince=new Date(Date.parse(snapshot)-89*86400000).toISOString().slice(0,10);
const state={kind:'all',later:'all',types:[]};
// Score or event view, shared by every demo: a switch or a card turned anywhere changes them all.
let viewMode='score';
const viewers=[];
function setMode(m){
  if(m===viewMode)return;
  viewMode=m;
  viewers.forEach(update=>update(m));
}
function matchingEvent(p){
  if(viewMode!=='event'||!state.types.length)return trouble(p);
  return weekEvents(p).find(v=>v.types.some(t=>state.types.includes(t)));
}
function eventStatus(p,v){
  if(passed(p))return 'past';
  return v===first(p)&&v.date>=liveSince&&v.date<=snapshot?'live':'';
}
const symbols={red:'x',yellow:'alert',green:'check'};
function pin(p, mode, recent=false, event=recent?matchingEvent(p):trouble(p)) {
  const v=recent?event:first(p);
  // Every shop changes shape with the view, also one without a yellow or red placard to show.
  if(mode==='event'&&!event)return '<span aria-hidden="true" class="fan none"><i>'+icon('check')+'</i></span>';
  if(p.king) return '<span class="badge rated">'+(100-v.points)+'</span>';
  const types=recent?[...new Set([...event.types,...cats(p)])]:event?.types;
  if(mode==='event' && types?.length) {
    const count=Math.min(types.length,3);
    return '<span aria-hidden="true" class="fan '+event.kind+' '+eventStatus(p,event)+'" style="--middle:'+(count-1)*.25+'">'+types.slice(0,3).map((c,i)=>'<i style="--angle:'+(i-(count-1)*.25)+';z-index:'+(4-i)+'">'+icon(c)+'</i>').join('')+'</span>';
  }
  return '<span class="badge '+v.kind+(passed(p)?' ring '+event.kind+'Ring':'')+'">'+(v.score??icon(symbols[v.kind]))+'</span>';
}
const credit='<small class="credit">'+[['OpenFreeMap','https://openfreemap.org/'],['OpenMapTiles','https://openmaptiles.org/'],['© OpenStreetMap','https://www.openstreetmap.org/copyright']].map(([a,b])=>'<a target="_blank" rel="noopener" href="'+b+'">'+a+'</a>').join(' · ')+'</small>';
const cities=[
  ['San José',37.348,-121.886,1],['Palo Alto',37.458,-122.16,1],['Fremont',37.515,-121.971,1],['Mountain View',37.386,-122.089],['Milpitas',37.44,-121.903],['Los Altos',37.362,-122.114],['Cupertino',37.317,-122.036],['Sunnyvale',37.374,-122.009],['Santa Clara',37.36,-121.948],['West San José',37.294,-121.982],['East Foothills',37.385,-121.822],['Saratoga',37.267,-122.03],['Campbell',37.283,-121.949],['Newark',37.524,-122.048],['Alviso',37.428,-121.975],['Los Gatos',37.232,-121.975],['Evergreen',37.31,-121.788],['Stanford',37.421,-122.166],['San Francisco Bay',37.505,-122.105,2],['San José Airport',37.37,-121.926,2],['Great Mall',37.416,-121.9,2]
];
// Each offline basemap covers a different Web Mercator tile rectangle.
const villageLabels=[['University Village',47.6647,-122.2996],['NE 45th St',47.65995,-122.3023]];
function xy(p){
  if(p.king) return [((p.lon+180)*16384/360-2625)/2,((1-Math.asinh(Math.tan(p.lat*Math.PI/180))/Math.PI)*8192-5717)/3];
  return [((p.lon+180)*4096/360-657)/6,((1-Math.asinh(Math.tan(p.lat*Math.PI/180))/Math.PI)*2048-1586)/5];
}
class DemoMap {
  constructor(id, opts={}) {
    this.el=$(id);
    this.opts=opts;
    this.zoom=1;
    this.center=opts.center || [.49,.523];
    this.mode='score';
    this.el.innerHTML='<div class="plane" aria-hidden="true"></div><div class="names" aria-hidden="true"></div><div class="pins"></div><div class="bubble"></div>' +
      (opts.simple?'':'<div class="zoom"><button title="'+tr('放大','Zoom in')+'" aria-label="'+tr('放大','Zoom in')+'">'+icon('add')+'</button><button title="'+tr('缩小','Zoom out')+'" aria-label="'+tr('缩小','Zoom out')+'">'+icon('shrink')+'</button><button title="'+tr('恢复范围','Reset the view')+'" aria-label="'+tr('恢复范围','Reset the view')+'">'+icon('fit')+'</button></div>')+credit;
    this.plane=$('.plane',this.el);
    this.bubble=$('.bubble',this.el);
    this.pins=$('.pins',this.el);
    this.buttons=$$('.zoom button',this.el);
    this.setNames(false);
    this.buttons.forEach((b,i)=>b.onclick=()=>{
      this.zoom=i===2?1:Math.min(3.5,Math.max(1,this.zoom*(i===0?1.48:1/1.48)));
      if(i===2||this.zoom===1)this.center=opts.center||[.49,.523];
      else if(i===0 && this.selected)this.center=xy(this.selected);
      this.draw(true);
    });
    this.bindDrag();
    this.places=[];
    this.nodes=new Map();
    this.ro=new ResizeObserver(()=>this.draw());this.ro.observe(this.el);
  }
  setNames(king) {
    this.king=king;
    this.el.classList.toggle('village',king);
    $('.names',this.el).replaceChildren();
    this.names=(king?villageLabels:cities).map(([name,lat,lon,level])=>{
      const el=document.createElement('span');
      el.textContent=name;el.className=level===1?'major':level===2?'water':'';
      $('.names',this.el).append(el);
      return {el,point:xy({lat,lon,king})};
    });
  }
  bindDrag(){
    if(this.opts.simple)return;
    let start,frame;
    this.el.addEventListener('pointerdown',e=>{
      if(e.button!==0||e.target.closest('button,a,.bubble'))return;
      start={x:e.clientX,y:e.clientY,c:this.center,id:e.pointerId};
    });
    this.el.addEventListener('pointermove',e=>{
      if(!start||e.pointerId!==start.id)return;
      const dx=e.clientX-start.x,dy=e.clientY-start.y;
      if(Math.hypot(dx,dy)<4)return;
      this.el.setPointerCapture(e.pointerId);
      this.center=[start.c[0]-dx/this.width,start.c[1]-dy/this.height];
      this.el.classList.add('moving');
      if(!frame) frame=requestAnimationFrame(()=>{ frame=0;this.draw(); });
    });
    const end=()=>{start=null;this.el.classList.remove('moving')};
    for(const key of ['pointerup','pointercancel','lostpointercapture'])this.el.addEventListener(key,end);
  }
  set(places,selected,mode='score',refocus=true){
    const changedArea=this.king!==!!selected?.king;
    if(changedArea) this.setNames(!!selected?.king);
    this.selected=selected;this.places=places;
    if(refocus && selected && (this.opts.simple || this.zoom>1)) this.center=xy(selected);
    const drawn=this.nodes.size>0,turned=mode!==this.mode;
    this.mode=mode;
    // Markers are kept between changes, so cards can fan out and move instead of being drawn anew.
    for(const [p,b] of this.nodes)if(!places.includes(p)){
      this.nodes.delete(p);
      if(changedArea||this.opts.simple)b.remove();else popOut(b);
    }
    places.forEach(p=>{
      const known=this.nodes.get(p),b=known||document.createElement('button');
      if(!known){
        b.dataset.pin=p.id;
        b.className='place';
        this.nodes.set(p,b);
      }
      const visit=this.opts.recent?matchingEvent(p):this.opts.visit||trouble(p);
      const status=visit&&eventStatus(p,visit);
      const description=mode==='event'&&visit?visit.types.map(t=>issues[t]).join(tr('、',', '))+(status==='live'?tr('，未见后续通过记录',', no passed follow-up found'):status==='past'?tr('，后续已通过',', passed since'):''):mode==='event'?tr('没有黄牌或红牌事件','No yellow or red placards'):labels[first(p).kind];
      b.setAttribute('aria-label',label(p)+comma+(p.king&&mode!=='event'?tr('门口评级良好，最近检查扣 0 分','rated Good at the door, 0 points off at the latest visit'):description));
      b.setAttribute('aria-pressed',String(selected===p));
      const face=pin(p,mode,this.opts.recent,visit);
      b.onclick=()=>this.opts.select(p);
      if(!known){
        b.innerHTML=face;this.pins.append(b);
        if(drawn&&!changedArea&&!this.opts.simple)popIn(b.firstElementChild);
      }else if(b.face!==face){
        // Changing the view turns the markers over in a wave from left to right.
        if(turned)turnFace(b,face,this.opts.simple?0:Math.max(0,Math.min(1,b.offsetLeft/(this.el.clientWidth||1)))*220);
        else b.innerHTML=face;
      }
      b.face=face;
    });
    const bubbleFor=this.bubble.hidden?null:this.bubble.dataset.shop;
    this.bubble.hidden=!selected||this.opts.simple;
    if(!this.bubble.hidden){
      const p=selected,event=this.opts.recent?matchingEvent(p):mode==='event'&&trouble(p),v=event||first(p);
      this.bubble.dataset.shop=p.id;
      const info = event? (issueList(v.types) + (passed(p)?' · '+tr(shortDate(first(p))+' 已通过','passed '+shortDate(first(p))):'')) : mode==='event'? tr('没有黄牌或红牌','No yellow or red placards') :
        tr(labels[v.kind]+' · '+(v.follow?'复查':'')+meaning[v.kind]+scoreText(v),labels[v.kind]+', '+(v.follow?meaning[v.kind]+' at the follow-up':v.score!=null?'score '+v.score:meaning[v.kind]));
      this.bubble.innerHTML='<button class="popClose" aria-label="'+tr('关闭门店提示','Close')+'">'+icon('x')+'</button><button class="popBody"><b>'+label(p)+'</b><small>'+p.address+'</small><span>'+date(v)+gap+info+'</span><strong>'+tr('检查详情','Inspection details')+icon('right')+'</strong></button>';
      $('.popClose',this.bubble).onclick=()=>this.opts.select(null);
      $('.popBody',this.bubble).onclick=()=>openRecord(p,event||undefined);
    }
    this.draw(!changedArea);
    if(drawn&&!this.bubble.hidden&&bubbleFor!==selected.id&&!reduced.matches)this.bubble.animate([{opacity:0,scale:.96},{opacity:1,scale:1}],{duration:240,easing:'cubic-bezier(.22,1,.36,1)'});
  }
  draw(animate=false){
    const w=this.el.clientWidth,h=this.el.clientHeight;
    if(!w||!h)return;
    const wide=w>500;
    let base=Math.max(w*(this.opts.scale||(wide?1.06:1.15)),h*(this.king?1.45:this.opts.simple?2.52:1.2));
    // Near the south edge of the basemap, zoom in enough to lift the marker above the drawer.
    if(this.el.id==='detailMap'&&innerWidth<768)base=Math.max(base,Math.min(base*1.8,h*.77/(1-this.center[1])/(this.king?1.5:5/6)));
    const width=this.width=base*this.zoom;
    const height=this.height=width*(this.king?1.5:5/6);
    let anchor=this.el.id==='detailMap' && innerWidth >= 768 ? .5 : this.opts.anchor || .5;
    const inPhone=this.el.id==='phoneMap';
    if(inPhone && this.el.closest('.android[data-mode=menu]'))anchor=Math.max(anchor,168/h);
    const left=Math.round(Math.min(0,Math.max(w-width,w*.5-width*this.center[0])));
    const top=Math.round(Math.min(0,Math.max(h-height,h*anchor-height*this.center[1])));
    this.el.classList.toggle('ease',animate && !reduced.matches);
    Object.assign(this.plane.style,{left:left+'px',top:top+'px',width:width+'px',height:height+'px'});
    const pos=([x,y])=>[Math.round(left+x*width),Math.round(top+y*height)];
    const used=this.opts.simple?[]:[[w-28,h-98,29,70]];
    if(this.el.id==='heroMap'){const s=$('#heroView');used.push([s.offsetLeft+s.offsetWidth/2,s.offsetTop+s.offsetHeight/2,s.offsetWidth/2,s.offsetHeight/2])}
    if(inPhone)used.push([w/2,$('.credit',this.el).offsetTop+10,w/2,12]);
    const put=(el,x,y)=>{el.style.left=x+'px';el.style.top=y+'px'};
    const points=this.places.map(p=>{const [x,y]=pos(xy(p));return {p,x,y,ox:x,oy:y,el:this.nodes.get(p)}});
    if(!this.opts.simple) spread(points,w,h);
    for(const {p,x,y,ox,oy,el} of points){
      put(el,x,y);
      el.hidden=x<3||y<3||x>w-3||y>h-3;
      const line=Math.hypot(x-ox,y-oy);
      el.style.setProperty('--dist',line>12?line+'px':'0px');
      el.style.setProperty('--dir',Math.atan2(oy-y,ox-x)+'rad');
      used.push([x,y,19,19]);
      if(p!==this.selected||this.opts.simple)continue;
      this.bubble.hidden=el.hidden;
      if (el.hidden) continue;
      const bw=this.bubble.offsetWidth,bh=this.bubble.offsetHeight;
      const above=y>=bh+34 || y+bh+53>h;
      const by=Math.max(5,Math.min(h-bh-21,above?y-bh-29:y+28));
      const pad=by+bh>h-180?68:10;
      const min=Math.max(8,x-bw+17), max=Math.min(w-bw-pad,x-17);
      const preferred=Math.round(Math.max(8,Math.min(w-bw-pad,x-bw/2)));
      const slots=[preferred,preferred-36,preferred+36,preferred-65,preferred+65,min,max].filter(px=>px>=7 && px+bw<=w-pad+1 && px<x-13 && px+bw>x+13);
      const penalty=px=>points.reduce((n,q)=>{
        if(q.p===p||q.y<by-25||q.y>by+bh+25||q.x<px-25||q.x>px+bw+25)return n;
        return n+1;
      },0);
      const bx=slots.sort((a,b)=>penalty(a)-penalty(b))[0]??preferred;
      if(this.el.id==='heroMap'){
        for(const q of points) if(q.p!==p && q.x>bx-19&&q.x<bx+bw+19&&q.y>by-19&&q.y<by+bh+19)q.occluded=true;
      }
      put(this.bubble,bx,by);
      this.bubble.classList.toggle('below',!above);
      this.bubble.style.setProperty('--point',Math.max(15,Math.min(bw-15,x-bx))+'px');
      used.push([bx+bw/2,by+bh/2,bw/2,bh/2]);
    }
    for(const {el,occluded} of points)el.style.visibility=occluded?'hidden':'';
    // Measure the labels together before moving any of them.
    const boxes=this.names.map(({el,point})=>({el,point,a:el.offsetWidth/2,b:el.offsetHeight/2}));
    for (const {el,point,a,b} of boxes) {
      const [x,y]=pos(point);
      const hide=x<a+6||x>w-a-6||y<b+6||y>h-20||used.some(([u,v,m,n])=>Math.abs(x-u)<m+a+4 && Math.abs(y-v)<n+b+3);
      el.style.visibility=hide?'hidden':'visible';
      put(el,x,y);
      if(!hide)used.push([x,y,a,b]);
    }
    if(this.buttons.length){this.buttons[0].disabled=this.zoom>=3.5;this.buttons[1].disabled=this.zoom<=1}
  }
}
// Short leaders preserve the original coordinates where tap targets would overlap.
function spread(points,w,h){
  const visible=points.filter(a=>a.x>3&&a.y>3&&a.x<w-3&&a.y<h-3);
  for(let pass=0;pass<16;pass++)visible.forEach((a,i)=>{
    for(const b of visible.slice(i+1)){
      const dx=a.x-b.x,dy=a.y-b.y,d=Math.hypot(dx,dy);
      if(!d||d>=47)continue;
      const k=(47-d)/2/d;
      a.x+=dx*k;a.y+=dy*k;b.x-=dx*k;b.y-=dy*k;
    }
    a.x=Math.max(22,Math.min(a.x,a.y>h-190?w-(w>450?86:72):w-22));a.y=Math.max(24,Math.min(a.y,h-50));
  });
}


const pointsOff=n=>tr('扣 '+n+' 分',plural(n,'point')+' off');
function villageFace(p) {
  const rating='<svg viewBox="0 0 96 96" width="42" height="42" aria-hidden="true" stroke="#14191e" stroke-width="4.8" stroke-linecap="round"><circle cx="48" cy="48" r="43" fill="white"/><path d="M31 40q5.5-6 11 0M54 40q5.5-6 11 0M29 54c5 12 33 12 38 0" fill="none"/></svg>';
  return '<span class="front rated">'+rating+'<span><small>'+tr('门口评级','Door rating')+'</small><b>'+tr('良好 · ','')+p.grade+'</b></span><span class="deduction"><small>'+tr(shortDate(first(p))+' 合格','Passed '+shortDate(first(p)))+'</small><b>'+pointsOff(first(p).points)+'</b></span><span class="hint">'+icon('flip')+'</span></span>';
}
const turnOver=back=>back?tr('翻面查看评分','Turn over for the score'):tr('翻面查看事件','Turn over for events');
// Each demo uses the same pin, sheet, inspection history and flip behavior.
function detail(host,p,mode,change,compact=false,event=trouble(p),rise=false){
  const latest=first(p);
  const back=mode==='event';
  const issue=event?event.types.slice(0,3).map(t=>'<span>'+icon(t)+(cardNames[t]||issues[t])+'</span>').join(''):p.king?tr('三次检查均合格，未扣分','Passed all three visits, no points off'):tr('没有黄牌或红牌事件','No yellow or red placards');
  const explanation=event ? tr(shortDate(event)+' 查出'+(passed(p)?' · '+shortDate(latest)+' 复查通过':''),'Found '+shortDate(event)+(passed(p)?' · passed '+shortDate(latest):'')):tr('本页收录的检查','Inspections on this page');
  const face=p.king?villageFace(p):'<span class="front '+latest.kind+'"><span><small>'+date(latest)+(latest.follow?tr(' 复查',' follow-up'):tr(' 检查',' inspection'))+'</small><b>'+labels[latest.kind]+comma+meaning[latest.kind]+(latest.score!=null?gap+tr(latest.score+' 分',latest.score):'')+'</b></span><span class="hint">'+tr('看事件','Events')+icon('flip')+'</span></span>';
  const reverse='<span class="reverse"><span><small>'+explanation+'</small><b>'+issue+'</b></span><span class="hint">'+tr('看评分','Score')+icon('flip')+'</span></span>';
  const visitLabel=v=>p.king?pointsOff(v.points):labels[v.kind]+scoreText(v);
  host.innerHTML=(compact?'<button class="grip" aria-label="'+tr('切换面板高度','Change the panel height')+'"></button>':'')+'<div class="recordHead"><div><h3>'+label(p)+'</h3><small>'+p.address+'</small></div><a target="_blank" rel="noopener" aria-label="'+(p.king&&!seattleReady?tr('查看县公开记录','See the county record'):tr('在正式地图中查看','See it on the real map'))+'"  href="'+shop(p)+'">'+icon('out')+'</a></div>'+
    '<button class="flip" aria-pressed="'+back+'" aria-label="'+turnOver(back)+'"><span class="tilt"><span class="flipper">'+face+reverse+'</span></span></button>'+
    '<div class="history" role="group" aria-label="'+tr('检查日期','Inspection dates')+'">'+p.visits.map((v,i)=>'<button data-visit="'+i+'" class="tag '+v.kind+'">'+visitLabel(v)+'<small>'+date(v)+'</small></button>').join('')+'</div><div class="visit" aria-live="polite"></div>';
  const flip=$('.flip',host), flipper=$('.flipper',host);
  function announce(reversed){
    const side=$(reversed?'.reverse':'.front',flip);
    const info=$$('small,b',side).map(el=>el.textContent).join(comma);
    flip.setAttribute('aria-label',info+tr('。','. ')+turnOver(reversed));
  }
  announce(back);
  function show(v) {
    choose($('.history',host),$('[data-visit="'+p.visits.indexOf(v)+'"]',host));
    const orig=v.quotes?.length?'<details><summary>'+tr('检查原文节选','From the inspector’s report')+icon('chev')+'</summary>'+v.quotes.map(([code,text])=>'<p lang="en">'+code+' · '+esc(text)+'</p>').join('')+'</details>':'';
    const report=p.king?link(p.source,tr('县公开记录','County record')):link(pdf(v.ref),tr('官方报告','Official report'));
    $('.visit',host).innerHTML='<div class="visitLine"><b>'+date(v)+visitName(v)+'</b>'+report+'</div><p>'+excerpt(v)+'</p>'+orig;
    emphasize($('.visit',host));
    if(orig) $('details',host).ontoggle=()=>{if($('details',host).open && compact)drawerOf(host).snap(2)};
  }
  $$('[data-visit]',host).forEach((b,i)=>b.onclick=()=>show(p.visits[i]));
  show(back&&event?event:latest);
  // A single angle drives both sides of the card and all three postcards, including partial drags.
  const pivot=host.closest('[data-comic]')||flipper;
  let angle=back?-180:0,drag=null,swiped=false;
  const previous=parseFloat(pivot.style.getPropertyValue('--turn'));
  if(Number.isFinite(previous)&&(previous-angle)%360===0)angle=previous;
  pivot.classList.remove('held');
  pivot.style.setProperty('--turn',angle+'deg');
  function turn(step){
    angle+=step;const reversed=Math.abs(angle/180)%2===1;
    pivot.style.setProperty('--turn',angle+'deg');
    flip.setAttribute('aria-pressed',String(reversed));
    announce(reversed);
    change(reversed?'event':'score');
    show(reversed&&event?event:latest);
    setMode(reversed?'event':'score');
  }
  // Follow the other demos. A card that is already on that side stays as it is.
  host.follow=m=>{
    const reversed=flip.getAttribute('aria-pressed')==='true';
    if(reversed!==(m==='event'))turn(reversed?180:-180);
  };
  flip.onpointerdown=e=>{if(e.button===0){drag={x:e.clientX,y:e.clientY,delta:0};swiped=false}};
  flip.onpointermove=e=>{
    if(!drag)return;
    const dx=e.clientX-drag.x;
    if(!swiped && (Math.abs(dx)<6||Math.abs(dx)<Math.abs(e.clientY-drag.y)))return;
    flip.setPointerCapture(e.pointerId);
    swiped=true;pivot.classList.add('held');
    drag.delta=Math.max(-180,Math.min(180,180*dx/flip.offsetWidth));
    if(!reduced.matches)pivot.style.setProperty('--turn',(angle+drag.delta)+'deg');
  };
  function end(e){
    if(!drag)return;
    pivot.classList.remove('held');
    pivot.style.setProperty('--turn',angle+'deg');
    if(e.type==='pointerup'&&Math.abs(drag.delta)>55) turn(Math.sign(drag.delta)*180);
    drag=null;
  }
  flip.onpointerup=flip.onpointercancel=end;
  flip.onclick=e=>{if(!swiped||!e.detail)turn(flip.getAttribute('aria-pressed')==='true'?180:-180)};
  leanCard(flip);
  if(compact)drawerOf(host).reset(rise);
}
const drawers=new Map();
function drawerOf(host){
  if(!drawers.has(host))drawers.set(host,makeDrawer(host,n=>{
    const target=host.id==='phoneSheet'?phoneMap:modalMap;
    target.opts.anchor=n===0 ? .34 : .23;
    target.draw(true);
  }));
  return drawers.get(host);
}
const dialog=$('#detailDialog');
const modalMap=new DemoMap('#detailMap',{simple:true,scale:3.4,anchor:.236,select:()=>$('#recordSheet .flip').click()});
let returnFocus,closing=null;
function openRecord(p,visit=trouble(p)) {
  const mode=viewMode;
  const wasOpen=dialog.open&&!closing;
  if(closing){closing.onfinish=null;closing.cancel();closing=null}
  returnFocus=document.activeElement;
  if(!dialog.open){
    dialog.showModal();
    if(!reduced.matches)dialog.animate([{opacity:0},{opacity:1}],{duration:200,easing:'ease-out'});
  }
  if(!history.state?.previewDetail)history.pushState({previewDetail:true,ref:visit?.ref},'','#detail-'+p.id);
  modalMap.opts.visit=visit;
  modalMap.set([p],p,mode);
  detail($('#recordSheet'),p,mode,m=>modalMap.set([p],p,m),true,visit,!wasOpen);
  // On a wide screen the details are a panel at the side.
  if(!wasOpen&&!reduced.matches&&innerWidth>=768)$('#recordSheet').animate([{opacity:0,translate:'16px 0'},{opacity:1,translate:'0 0'}],{duration:300,easing:'cubic-bezier(.22,1,.36,1)'});
  $('.closeDialog').focus({preventScroll:true});
}
function closeRecord(){
  if(!dialog.open||closing)return;
  const done=()=>{
    dialog.close();
    if(returnFocus?.isConnected)returnFocus.focus({preventScroll:true});
  };
  if(reduced.matches){done();return}
  const run=closing=dialog.animate([{opacity:1,translate:'0 0'},{opacity:0,translate:innerWidth<768?'0 40px':'0 8px'}],{duration:170,easing:'ease-in',fill:'forwards'});
  run.onfinish=()=>{closing=null;done();run.cancel()};
}
function leave(){
  if(history.state?.previewDetail)history.back();else closeRecord();
}
$('.closeDialog').onclick=leave;
dialog.oncancel=e=>{e.preventDefault();leave()};
dialog.onclick=e=>{if(e.target===dialog)leave()};
window.addEventListener('popstate',()=>{
  const p=get(location.hash.replace('#detail-',''));
  if(history.state?.previewDetail&&p){
    openRecord(p,p.visits.find(v=>v.ref===history.state.ref));
  }else closeRecord();
});
document.addEventListener('click',e=>{
  const action=e.target.closest('[data-open]');
  if(action?.closest("#conversation")){reportOnly(get(action.dataset.open));return}
  if(action)openRecord(get(action.dataset.open));
});

const storeMap=new DemoMap('#storeMap',{simple:true,scale:3.8,anchor:.132,select:()=>$('#branchDetail .flip').click()});
const branches=[GM,MV,ST];
// In the titles a placard is highlighted and a score underlined, each in the colour of its placard.
const stories=[
 [tr('<mark class="plate green">绿牌</mark>和 <u class="points yellow">61 分</u>，<br>怎么会在同一家店？','A <mark class="plate green">green placard</mark> and a <u class="points yellow">61</u>.<br>Same shop, really?'),tr('Great Mall 的 UME Tea 在 10 月 8 日吃了张黄牌，61 分。糯米超时还在用，洗餐具时跳过了消毒。','UME Tea at Great Mall got a yellow placard on October 8, with a score of 61. Sticky rice was still in use past its time limit, and staff skipped the sanitizing step when washing dishes.'),tr('10 月 19 日复查过了，换成绿牌。复查没有重新打分，所以 61 分还留在那儿。','It passed the follow-up on October 19 and went back to green. That visit came without a new score, so the 61 is still hanging around.')],
 [tr('<u class="points green">86 分</u>的<mark class="plate green">绿牌</mark>，<br>怎么还有飞虫？','An <u class="points green">86</u> and a <mark class="plate green">green placard</mark>.<br>So why the flies?'),tr('Castro St 这家 7 月 14 日通过了检查。冷柜里的牛奶测到 50°F，储物区和拖把池一带还有飞虫和干鼠粪。','The Castro St shop passed on July 14. Even so, milk in a cooler measured 50°F, and there were flying insects and dry rodent droppings around the storage area and mop sink.'),tr('所以绿牌不等于一点毛病都没有。翻到背面只有黄牌和红牌的事，这种小账得点开报告看。','So green doesn’t mean spotless. The back of the card only covers yellow and red placards. For the rest, open the report.')],
 [tr('两次 <u class="points green">100 分</u>，<br>还是原来那家吗？','Two perfect <u class="points green">100s</u>.<br>Still the same shop?'),tr('Stanford 的 Lasuen Mall 这家，2 月和 8 月的例行检查都没有列出违规。','The Lasuen Mall shop at Stanford had no violations listed at its routine inspections in February and August.'),tr('不过 8 月的报告提到了经营权变更。店名没换，地址没换，后厨可能已经换人了。','But the August report mentions a change of ownership. Same name, same address, maybe a whole new kitchen crew.')]
];
const strip=$('#branchList');
const comic=$('#shops');
const frames=[
  ['assets/tea-milpitas.svg','assets/tea-clock.svg',tr('在 Milpitas 的 Great Mall 门口举起奶茶','holding up a milk tea outside Great Mall in Milpitas'),tr('奶茶、计时钟和冰浴','milk tea, a timer and an ice bath')],
  ['assets/tea-castro.svg','assets/tea-probe.svg',tr('在 Castro Street 步行街喝奶茶','drinking milk tea on Castro Street'),tr('检查员测量冷藏温度','an inspector checking the refrigerator temperature')],
  ['assets/tea-stanford.svg','assets/tea-report.svg',tr('在胡佛塔和校园拱廊旁捧着奶茶看书','reading with a milk tea by Hoover Tower'),tr('奶茶和检查表','milk tea and an inspection form')]
];
strip.innerHTML=branches.map((b,i)=>{
  const [front,back]=frames[i];
  return '<button aria-controls="storyDemo storyTitle storyText"><span class="comic"><span class="sides">'+
    '<img alt="" draggable="false" width="218" height="154" src="'+front+'">'+
    '<img alt="" draggable="false" width="218" height="154" src="'+back+'">'+
    '</span></span>'+b.branch+'</button>';
}).join('');
const panels=$$('button',strip);
illustrationTheme();
// Reserve the height of the longest text so the comic stays under the pointer.
$('#storyText').innerHTML=stories.map(s=>'<span>'+s.slice(1).join('<br><br>')+'</span>').join('');
emphasize($('#storyText'));
function branch(i){
  const p=branches[i];
  const changed=$('#storyTitle').innerHTML!==stories[i][0];
  choose(strip,panels[i]);
  if(changed)$('#storyTitle').innerHTML=stories[i][0];
  $$('#storyText span').forEach((node,n)=>node.setAttribute('aria-hidden',String(n!==i)));
  if(changed)playIn($$('#storyText > span')[i]);
  const sync=m=>{
    comic.dataset.comic=m;
    panels.forEach((panel,n)=>panel.setAttribute('aria-label',branches[n].branch+comma+frames[n][m==='event'?3:2]));
    storeMap.set([p],p,m);
    $('#turn').innerHTML=icon('flip')+(m==='event'?tr('翻回评分','Back to the score'):tr('翻面看事件','Turn over for events'));
  };
  const mode=viewMode;
  detail($('#branchDetail'),p,mode,sync);
  sync(mode);
}
panels.forEach((b,i)=>b.onclick=()=>branch(i));
$('#turn').onclick=()=>$('#branchDetail .flip').click();
branch(0);
viewers.push(m=>$('#branchDetail').follow(m));
// Draw the marks when the title comes into view, not while it is still below the fold.
if(!reduced.matches){
  const title=$('#storyTitle');
  title.classList.add('undrawn');
  const drawTitle=new IntersectionObserver(entries=>{
    if(entries.some(entry=>entry.isIntersecting)){drawTitle.disconnect();title.classList.remove('undrawn')}
  },{threshold:.6});
  drawTitle.observe(title);
}

const highlights=[GM,DT,MV,ST,RAM,get('PR0410975'),get('PR0300664'),get('PR0377858')];
const heroMap=new DemoMap('#heroMap',{center:[.492,.552],select:p=>selectHero(p,false)});
const input=$('#query'),suggestions=$('#suggestions');
const normalize=s=>s.toLowerCase().replace(/[\s.,#-]/g,'').replace('鼎泰丰','dintaifung').replace('鼎泰豐','dintaifung');
let matches=[],cursor=-1;
function hideMatches(){
  suggestions.hidden=true;input.setAttribute('aria-expanded','false');
  input.removeAttribute('aria-activedescendant');cursor=-1;
}
// The on-screen keyboard can shrink the visual viewport without resizing the page.
function placeMatches(){
  if(suggestions.hidden)return;
  const box=$('#search').getBoundingClientRect(), vp=window.visualViewport;
  const top=vp?.offsetTop||0;
  const topEdge=Math.max(top,$('header').getBoundingClientRect().bottom);
  if(box.bottom<=topEdge||box.top>=top+(vp?.height||innerHeight))return hideMatches();
  const below=top+(vp?.height||innerHeight)-box.bottom-16;
  const above=box.top-topEdge-16;
  const up=below<165 && above>below;
  suggestions.classList.toggle('above',up);
  const space=Math.max(76,Math.floor(up?above:below));
  // Avoid a clipped address at the list boundary when there is room for full rows.
  const rows=Array.from(suggestions.querySelectorAll('[data-result]')).slice(0,4);
  const heights=rows.map(row=>row.offsetTop+row.offsetHeight+7);
  const limit=heights.filter(h=>h<=space).pop()||Math.min(305,space);
  suggestions.style.setProperty('--space',limit+'px');
}
for(const view of [window,window.visualViewport]){
  view?.addEventListener('resize',placeMatches);
  view?.addEventListener('scroll',placeMatches,{passive:true});
}
function selectHero(p,fromSearch){
  hideMatches();
  if(p && fromSearch)input.value=label(p);
  else if(input.value && !fromSearch)input.value='';
  $('#clear').hidden=!input.value;
  if(fromSearch){heroMap.center=heroMap.opts.center;heroMap.zoom=1}
  const points=p&&!highlights.includes(p)?[p,...highlights.filter(q=>Math.hypot(q.lat-p.lat,q.lon-p.lon)>.055)]:highlights;
  heroMap.set(points,p,viewMode);
  if(fromSearch && p){
    input.blur();
    if(matchMedia('(max-width:767px)').matches && heroMap.el.getBoundingClientRect().bottom>innerHeight)heroMap.el.scrollIntoView({behavior:reduced.matches?'instant':'smooth',block:'center'});
  }
}
function find(){
  const value=normalize(input.value);
  matches=[GM,MV,ST,DT,RAM,...week.filter(p=>p!==RAM)].filter(p=>normalize(label(p)+p.name+p.address).includes(value)).slice(0,6);
  $('#clear').hidden=!input.value;
  heroMap.set(value?matches:highlights,null,viewMode);
  suggestions.innerHTML=matches.length?matches.map((p,i)=>'<button role="option" id="suggest-'+i+'" data-result="'+i+'">'+icon('pin')+'<span><b>'+label(p)+'</b><small>'+p.address+'</small></span>'+icon('right')+'</button>').join(''):'<div class="miss">'+tr('首页只放了 15 家店，没有这家。','This page only has 15 places, and that’s not one of them. ')+link(live,tr('去地图上搜','Search the map'))+'</div>';
  suggestions.hidden=false;
  suggestions.scrollTop=0;
  placeMatches();
  cursor=-1;input.setAttribute('aria-expanded','true');input.removeAttribute('aria-activedescendant');
}
input.oninput=find;
input.onfocus=find;
input.onclick=()=>{if(suggestions.hidden)find()};
input.onkeydown=e=>{
  if(e.isComposing)return;
  if(e.key==='Escape'&&!suggestions.hidden){e.preventDefault();hideMatches();return}
  if(!['ArrowDown','ArrowUp'].includes(e.key))return;
  e.preventDefault();
  if(suggestions.hidden)find();
  if(!matches.length)return;
  cursor=(cursor+(e.key==='ArrowDown'?1:cursor===-1?0:-1)+matches.length)%matches.length;
  input.setAttribute('aria-activedescendant','suggest-'+cursor);
  $$('[data-result]').forEach((b,i)=>b.setAttribute('aria-selected',String(i===cursor)));
  const row=$('#suggest-'+cursor);
  const start=row.offsetTop-6,end=row.offsetTop+row.offsetHeight+6;
  if(start<suggestions.scrollTop)suggestions.scrollTop=start;
  else if(end>suggestions.scrollTop+suggestions.clientHeight)suggestions.scrollTop=end-suggestions.clientHeight;
};
$('#search').onsubmit=e=>{e.preventDefault();if(suggestions.hidden)find();if(matches.length)selectHero(matches[Math.max(0,cursor)],true)};
suggestions.onclick=e=>{const b=e.target.closest('[data-result]');if(b)selectHero(matches[Number(b.dataset.result)],true)};
$('#clear').onclick=()=>{input.value='';selectHero(null,true);input.focus()};
document.addEventListener('click',e=>{if(!e.target.closest('.lookup,[data-find]'))hideMatches()});
document.addEventListener('focusin',e=>{if(!e.target.closest('.lookup,[data-find]'))hideMatches()});
$$('[data-find]').forEach(b=>b.onclick=()=>{
  if(b.dataset.find==='UME Tea'){input.focus();input.value=b.dataset.find;find()}
  else selectHero(b.dataset.find==='DTF'?DT:RAM,true);
});
selectHero(DT,false);
viewers.push(m=>{heroMap.set(heroMap.places,heroMap.selected,m,false);choose($('#heroView'),$('#heroView [data-mode='+m+']'))});
$$('#heroView button').forEach(b=>b.onclick=()=>setMode(b.dataset.mode));

const eventMap=new DemoMap('#eventMap',{recent:true,select:p=>focusPlace(p)});
let visibleWeek=[],activePlace=null;
function focusPlace(p){
  activePlace=p;
  eventMap.set(visibleWeek,p,viewMode);
  const list=$('#placeList');
  $$('#placeList [data-row]').forEach(b=>{
    b.setAttribute('aria-pressed',String(b.dataset.row===p?.id));
    if(b.dataset.row===p?.id){
      if(list.scrollWidth>list.clientWidth)list.scrollLeft=b.offsetLeft;
      else if(b.offsetTop<list.scrollTop||b.offsetTop+b.offsetHeight>list.clientHeight+list.scrollTop)list.scrollTop=b.offsetTop;
    }
  });
}
// Problems from another visit this week keep their own date. They may be fixed by the date shown first.
const otherVisits=(p,v)=>weekEvents(p).filter(o=>o!==v).map(o=>[o,o.types.filter(t=>!v.types.includes(t))]).filter(([,types])=>types.length)
  .map(([o,types])=>'<small>'+shortDate(o)+tr(' 另查出　',' also found: ')+issueList(types)+'</small>').join('');
const rowNodes=new Map();
const rowText=p=>{
  const v=matchingEvent(p);
  return '<span><b>'+p.name+'</b><small>'+shortDate(v)+gap+(viewMode==='event'?issueList(v.types):labels[v.kind]+(v.score===null?'':' · '+tr(v.score+' 分','score '+v.score)))+'</small>'+(viewMode==='event'?otherVisits(p,v):'')+(passed(p)?'<small class="good">'+tr(shortDate(first(p))+' 复查已通过','Passed follow-up '+shortDate(first(p)))+'</small>':'')+'</span>'+icon('right');
};
// Rows are kept between filters, so the ones that stay can slide to their new place.
function drawRows(){
  const list=$('#placeList'),turned=list.dataset.view!==viewMode;
  const same=visibleWeek.length===rowNodes.size&&visibleWeek.every(p=>rowNodes.has(p));
  list.dataset.view=viewMode;
  shiftRows(list,()=>{
    for(const [p,row] of rowNodes)if(!visibleWeek.includes(p)){row.remove();rowNodes.delete(p)}
    $('.miss',list)?.remove();
    visibleWeek.forEach((p,i)=>{
      const face=pin(p,viewMode,true),text=rowText(p);
      let row=rowNodes.get(p);
      if(!row){
        row=document.createElement('button');
        row.className='storeRow';row.dataset.row=p.id;
        row.innerHTML='<span class="rowPin">'+face+'</span>'+text;
        rowNodes.set(p,row);
      }else{
        const holder=row.firstElementChild;
        if(row.face!==face){if(turned)turnFace(holder,face,Math.min(i,8)*28);else holder.innerHTML=face}
        if(row.text!==text){while(holder.nextSibling)holder.nextSibling.remove();holder.insertAdjacentHTML('afterend',text)}
      }
      row.face=face;row.text=text;
      if(list.children[i]!==row)list.insertBefore(row,list.children[i]||null);
    });
    if(!visibleWeek.length)list.insertAdjacentHTML('beforeend','<div class="miss">'+tr('这么一筛，一家都不剩了。','Nothing left after all that filtering. ')+'<button class="link" data-reset>'+tr('重新来','Start over')+'</button></div>');
    if(!same){list.scrollTop=0;list.scrollLeft=0}
  });
}
function refreshEvents(){
  const base=week.filter(p=>(state.kind==='all'||state.kind===trouble(p).kind)&&(state.later==='all'||(state.later==='passed')===passed(p)));
  visibleWeek=base.filter(p=>viewMode==='score'||!state.types.length||cats(p).some(t=>state.types.includes(t)));
  const found=visibleWeek.reduce((n,p)=>n+weekEvents(p).length,0);
  const repassed=visibleWeek.filter(passed).length;
  if(!$('#eventCount').children.length)$('#eventCount').innerHTML=tr('<b><span></span> 家</b> · <span></span> 次黄牌或红牌 · <span></span> 家后续已通过','<b><span></span> <i></i></b> · <span></span> yellow or red · <span></span> passed since');
  if(lang==='en')$('#eventCount i').textContent=visibleWeek.length===1?'place':'places';
  $$('#eventCount>b>span,#eventCount>span').forEach((el,i)=>roll(el,[visibleWeek.length,found,repassed][i]));
  $('#legend').textContent=viewMode==='score'?tr('圆形为绿牌或黄牌，方形为红牌。数字是单店分数。','Circles are green or yellow placards, squares are red. The number is the score.'):tr('红光是还没查到复查通过，虚线是后来过了。','A red glow means we found no passed follow-up yet. Dashed means it has passed since.');
  if(!$('#apply span'))$('#apply').innerHTML=tr('<span>查看 <b></b> 家</span>','<span>Show <b></b></span>');
  roll($('#apply b'),visibleWeek.length);
  const filterCount=Number(state.kind!=='all')+Number(state.later!=='all')+(viewMode==='event'?state.types.length:0);
  $('#filterOpen').innerHTML=icon('adjust')+tr('筛选','Filter')+(filterCount?' ('+filterCount+')':'');
  $('#types').hidden=viewMode==='score';
  $$('[data-type]').forEach(b=>{
    b.setAttribute('aria-pressed',String(state.types.includes(b.dataset.type)));
    roll($('small',b),base.filter(p=>cats(p).includes(b.dataset.type)).length);
  });
  drawRows();
  if(!visibleWeek.includes(activePlace))activePlace=null;
  eventMap.zoom=1;eventMap.center=eventMap.opts.center||[.49,.523];
  focusPlace(activePlace);
}
const stacked=matchMedia('(max-width:767px)');
function syncFilterLayers(){
  const open=!$('#filters').hidden;
  $('#placeList').inert=open;
  $('#eventMap').inert=open&&stacked.matches;
}
stacked.addEventListener('change',syncFilterLayers);
function showFilter(open){
  const was=!$('#filters').hidden;
  $('#filters').hidden=!open;
  $('#filterOpen').setAttribute('aria-expanded',String(open));
  syncFilterLayers();
  if(open){$('#filters').scrollTop=0;if(!was)playIn($('#filters'))}
}
$('#filterOpen').onclick=()=>showFilter($('#filters').hidden);
$('#apply').onclick=()=>{showFilter(false);$('#filterOpen').focus({preventScroll:true})};
$('#types').innerHTML='<div class="groupLabel">'+tr('问题类型 · 可多选','Problem type · pick any')+'</div>'+Object.entries(issues).map(([k,t])=>'<button data-type="'+k+'">'+icon(k)+t+' <small></small></button>').join('');
$('#nearby').addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
  const d=b.dataset;
  if(d.mode){setMode(d.mode);return}
  if(d.row){
    const p=get(d.row);
    if(p===activePlace)openRecord(p,matchingEvent(p));
    else focusPlace(p);
    return;
  }
  if('reset' in d){
    Object.assign(state,{kind:'all',later:'all',types:[]});
    for(const k of ['kind','later']) {const el=$('[data-'+k+'="all"]');choose(el.parentElement,el)}
  } else if(d.type){
    state.types=state.types.includes(d.type)?state.types.filter(t=>t!==d.type):state.types.concat(d.type);
  } else {
    const key=['kind','later'].find(k=>d[k]);if(!key)return;
    state[key]=d[key];choose(b.parentElement,b);
  }
  refreshEvents();
});
viewers.push(m=>{choose($('#view'),$('#view [data-mode='+m+']'));refreshEvents()});
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!dialog.open&&!$('#filters').hidden){
    showFilter(false);
    $('#filterOpen').focus({preventScroll:true});
  }
});
refreshEvents();
// Pause both the list and its map together while the demo is out of view.
const watchEvents=new IntersectionObserver(([entry])=>{
  entry.target.classList.toggle('offscreen',!entry.isIntersecting);
});
watchEvents.observe($('.viewer'));

const dining=(p,text,ref=first(p).ref)=>'<div class="itemAnswer"><div>'+shopButton(p,label(p))+link(pdf(ref),tr('报告','Report'))+'</div><p>'+text+'</p></div>';
const scenarios=[
  [tr('今晚想出去吃，帮我看下小红书收藏的那几家卫生咋样','Eating out tonight. Can you check how clean the places I saved on RedNote are?'),
   tr('小红书收藏 · 已授权 · 匹配到 3 家店','RedNote saves · connected · 3 places matched'),
   '<p><b>'+tr('我会选 Valley Fair 的鼎泰丰。','I’d go with Din Tai Fung at Valley Fair.')+'</b>'+tr('另两家都查出了温控问题。',' The other two both had temperature problems.')+'</p>'+
   dining(DT,tr('9 月 8 日是绿牌，100 分，没列违规。','Green placard on September 8, score 100, no violations listed.'))+
   dining(RAM,tr('12 月 21 日拿了黄牌。溏心蛋只有 109–111°F，保温温度偏低。','Yellow placard on December 21. Soft boiled eggs sat at 109–111°F, too cool for hot holding.'))+
   dining(GM,tr('10 月 8 日，糯米超时还在用，餐具没消毒。10 月 19 日复查通过。','On October 8, sticky rice was used past its time limit and dishes weren’t sanitized. It passed the follow-up on October 19.'),trouble(GM).ref)],
  [tr('Great Mall 那家 UME 卫生咋样？','How clean is the UME Tea at Great Mall?'),tr('查了 1 家店的检查报告 · Santa Clara 县','Checked reports for 1 place · Santa Clara County'),
   '<p><b>'+tr('10 月 19 日复查通过了。</b>你看到的 61 分，是 10 月 8 日那次黄牌的分数。','It passed the follow-up on October 19.</b> The 61 you see is from the yellow placard on October 8.')+'</p><p>'+tr('当时冰浴里的冰已经化了，燕麦奶测到 61°F，牛奶 52°F。糯米标着下午 3 点 10 分到时，3 点 39 分还在用。员工洗餐具时也跳过了消毒。','Back then the ice baths had completely melted, with oat milk at 61°F and milk at 52°F. Sticky rice was labeled to go by 3:10 PM and was still in use at 3:39 PM. Staff also skipped the sanitizing step when washing dishes.')+'</p><p>'+tr('复查没有列出违规，也没重新打分。','The follow-up listed no violations and didn’t come with a new score.')+'</p><div class="sources">'+link(pdf('DAVBI6TV9'),tr('10 月 8 日检查','October 8 inspection'))+link(pdf('DA5EM0I4A'),tr('10 月 19 日复查','October 19 follow-up'))+'</div>'+shopButton(GM,tr('看这家店的记录','See this shop’s record'))],
  [tr('想喝 UME，南湾哪家干净点？','Craving UME. Which South Bay shop is the cleanest?'),tr('查了 3 家分店的检查报告 · Santa Clara 县','Checked reports for 3 shops · Santa Clara County'),
   '<p>'+tr('只看这三家公开的检查记录，<b>我会先选 Stanford 那家。</b>检查日期不同，不能保证今天哪家最干净。','Going by the public records of these three, <b>I’d try the Stanford one first.</b> They were inspected on different days, so I can’t promise which is cleanest today.')+'</p>'+
   dining(ST,tr('8 月 11 日 100 分，没列违规。','Score 100 on August 11, no violations listed.'))+
   dining(MV,tr('7 月 14 日虽是绿牌，检查员仍记下了冷柜里 50°F 的牛奶，以及储物区和拖把池一带的飞虫、干鼠粪。','Green placard on July 14, but the inspector still noted milk at 50°F in a cooler, plus flying insects and dry rodent droppings around the storage area and mop sink.'))+
   dining(GM,tr('10 月 8 日温控和洗碗消毒有问题，10 月 19 日复查通过。','Trouble with temperatures and dish sanitizing on October 8. Passed the follow-up on October 19.'))],
  [tr('这周南湾有哪些店被查到要关门啊？','Which South Bay places got shut down this week?'),tr('查了 12 月 20 日至 26 日的检查 · Santa Clara 县','Checked inspections from December 20 to 26 · Santa Clara County'),
   '<p><b>'+tr('有 4 家拿了红牌，其中 2 家第二天就复查通过。','Four got red placards. Two of them passed a follow-up the very next day.')+'</b></p>'+
   dining(get('PR0372983'),tr('12 月 21 日查到活蟑螂和鼠粪。22 日复查通过。','Live cockroaches and rodent droppings on December 21. Passed the follow-up on the 22nd.'),'DAMBRBE2E')+
   dining(get('PR0410975'),tr('12 月 21 日发现活蟑螂，酒瓶里有果蝇。22 日复查通过。','Live cockroaches and fruit flies in a liquor bottle on December 21. Passed the follow-up on the 22nd.'),'DAZJFPP0O')+
   '<p>'+tr('','At ')+shopButton(get('PR0330423'),'Ocean Pearl')+tr(' 的复查仍发现活蟑螂，',', the follow-up still found live cockroaches. At ')+shopButton(get('PR0303568'),'Salmon Guys')+tr(' 的三槽水池水温最高只有 60°F。两家 23 日都拿了红牌，到 26 日还没查到后续通过记录，今天是否营业要再确认。',', water at the three-compartment sink got no warmer than 60°F. Both got red placards on the 23rd, and I found no passed follow-up as of the 26th. Check with them whether they’re open today.')+'</p>'],
  [tr('下周去西雅图，U Village 那家鼎泰丰卫生怎么样？','I’m in Seattle next week. How clean is the Din Tai Fung at U Village?'),tr('查了 1 家店的公开记录 · King County','Checked public records for 1 place · King County'),
   '<p><b>'+tr('这家门口的评级是 Good。</b>最近三次公开检查都没有扣分。','The sign at the door says Good.</b> No points off at the last three published inspections.')+'</p><p>'+tr('我查到的日期是 2026 年 9 月 14 日、4 月 3 日和 2025 年 10 月 2 日。这里的 0 是扣了 0 分，和湾区的百分制不能直接比。','Those were on September 14 and April 3, 2026, and October 2, 2025. Zero here means nothing taken off, so don’t compare it with Bay Area scores out of 100.')+'</p><p>'+tr('再往前看，2025 年 4 月 21 日那次，食品冷却这项扣了 25 分。','Further back, on April 21, 2025, it had 25 points off for food cooling.')+'</p>'+link(village.source,tr('King County 原始记录','King County record'))]
];
// The sample connector never opens an account. Its milestones are driven by visible playback time.
let scene=0, playback=null, progressReady;
const visitsOf=shops=>shops.reduce((sum,p)=>sum+p.visits.length,0);
const reds=week.filter(p=>weekEvents(p).some(v=>v.kind==='red'));
// What the simulated assistant looks up before it answers: [query, result].
const lookups=[[],
  [[tr('查找 Great Mall 的 UME Tea','Finding UME Tea at Great Mall'),GM.address],[tr('读取最近的检查记录','Reading the latest inspections'),tr('共 '+GM.visits.length+' 次',plural(GM.visits.length,'visit'))],[tr('对照例行检查和复查','Comparing the routine visit and the follow-up'),tr('10 月 8 日黄牌，10 月 19 日复查通过','Yellow on October 8, passed on October 19')]],
  [[tr('查找南湾的 UME Tea','Finding UME Tea in the South Bay'),tr('找到 3 家','3 found')],[tr('核对分店地址','Checking the addresses'),tr('Great Mall、Castro St、Stanford','Great Mall, Castro St, Stanford')],[tr('读取每家的检查记录','Reading each shop’s inspections'),tr('共 '+visitsOf([GM,MV,ST])+' 次',plural(visitsOf([GM,MV,ST]),'visit'))]],
  [[tr('筛选 12 月 20 日至 26 日的检查','Looking through December 20 to 26'),tr(week.length+' 家店有黄牌或红牌',plural(week.length,'place')+' with a yellow or red placard')],[tr('找出红牌','Picking out the red placards'),tr('共 '+reds.length+' 家',plural(reds.length,'place'))],[tr('核对后续复查','Checking for follow-ups'),tr(reds.filter(passed).length+' 家已通过，'+reds.filter(p=>!passed(p)).length+' 家未见通过',reds.filter(passed).length+' passed, '+reds.filter(p=>!passed(p)).length+' with no pass found')]],
  [[tr('查找 U Village 的鼎泰丰','Finding Din Tai Fung at U Village'),village.address],[tr('读取 King County 检查记录','Reading King County’s inspections'),tr('最近 '+village.visits.length+' 次都没有扣分','No points off in the last '+village.visits.length+' visits')],[tr('往前查旧记录','Looking further back'),tr('2025 年 4 月 21 日扣了 25 分','25 points off on April 21, 2025')]]
];
const stepDone=(doing,found)=>icon('check')+'<span>'+esc(doing)+'</span><small>'+esc(found)+'</small>';
const doneSteps=n=>lookups[n].map(([doing,found])=>'<li>'+stepDone(doing,found)+'</li>').join('');
const thread=$('.thread'), box=$('#conversation');
const previewStores=[DT,RAM,GM];
function prepareProgress(){
  if(!progressReady)progressReady=new Promise(resolve=>{
    const script=document.createElement('script');
    script.src='assets/progress.js'; script.async=true;
    script.onload=()=>resolve(window.mountCollectionCount);
    script.onerror=()=>resolve(null);
    document.head.append(script);
  });
  return progressReady;
}
const matchedStores=()=>previewStores.map(p=>'<li>'+icon('pin')+'<span>'+esc(label(p))+'</span><small>'+esc(p.address)+'</small></li>').join('');
function stopCounter(run){
  run.dispose?.();
  run.dispose=null;
  if(run.counter)run.counter.textContent=String(run.count);
}
function countUp(run){
  const begin=run.elapsed;
  if(!run.counter||begin<3950||begin>=7700||run.paused)return;
  stopCounter(run);
  if(window.mountCollectionCount){
    run.dispose=window.mountCollectionCount(run.counter,run.count,(7700-begin)/1000);
  }
}
function finish(){
  if(!playback)return;
  const run=playback;
  cancelAnimationFrame(run.frame);
  stopCounter(run);
  run.scan?.remove();
  run.answer.forEach(el=>el.hidden=false);
  joinPieces($('.reply',box));
  $('.from',box).hidden=false;
  $('.reply',box).hidden=false;
  $('.reply',box).classList.remove('streaming');
  playback=null;
  $('#replay').innerHTML=icon('clock')+tr('重播','Replay');
  $('#holdChat').hidden=true;
  box.removeAttribute('aria-busy');
  $('#chatStatus').textContent=tr('模拟查询完成，可以查看检查摘要。','The sample search is done. The summary is ready to read.');
}
function tick(now){
  const r=playback;
  if(!r||r.paused)return;
  r.elapsed=Math.max(0,now-r.zero);
  while(r.steps.length&&r.elapsed>=r.steps[0][0])r.steps.shift()[1]();
  if(!r.steps.length){finish();return}
  if(r.counter&&r.elapsed>=3950&&r.elapsed<7700){
    const f=(r.elapsed-3950)/3750;
    r.count=Math.floor(200*f);
    if(!r.dispose)r.counter.textContent=String(r.count);
    $('.progress i',r.scan).style.transform='scaleX('+f+')';
  }
  r.frame=requestAnimationFrame(tick);
}
function setPaused(value){
  const r=playback;
  if(!r||r.paused===value)return;
  r.paused=value;
  $('#holdChat').textContent=r.manual?tr('继续','Resume'):tr('暂停','Pause');
  if(value){cancelAnimationFrame(r.frame);stopCounter(r)}
  else{
    r.zero=performance.now()-r.elapsed;
    countUp(r);
    r.frame=requestAnimationFrame(tick);
  }
}
function tell(n,animate=true){
  finish();scene=n;choose($('.scenes'),$$('.scenes button')[n]);
  const [q,s,a]=scenarios[n];
  const trace=n?'<details><summary>'+icon('search')+s+icon('chev')+'</summary><ol class="steps">'+doneSteps(n)+'</ol></details>':'<details><summary>'+icon('book')+tr('已查看 200 条收藏 · 找到 3 家店','200 saves checked · 3 places found')+icon('chev')+'</summary><ol>'+matchedStores()+'</ol></details>';
  box.innerHTML='<div class="question">'+q+'</div><div class="from">'+trace+'</div><div class="reply">'+a+'</div>';
  emphasize($('.reply',box));
  const answer=Array.from($('.reply').children);
  box.style.minHeight='';
  $('#replay').hidden=reduced.matches;
  if(reduced.matches){$('#holdChat').hidden=true;return}
  if(!animate){
    // Reserve the final layout without flashing the answer before the first question.
    for(const node of $$('.from,.reply',box))node.style.visibility='hidden';
    $('#holdChat').hidden=true;
    $('#replay').textContent=tr('播放','Play');
    return;
  }
  box.style.minHeight=box.offsetHeight+'px';
  box.setAttribute('aria-busy','true');
  $('#chatStatus').textContent='';
  $('#replay').textContent=tr('显示全部','Show all');
  $('#holdChat').hidden=false;$('#holdChat').textContent=tr('暂停','Pause');
  $('.reply',box).classList.add('streaming');
  const r=playback={steps:[],answer,elapsed:0,zero:performance.now(),count:0,paused:false,manual:false};
  const at=(t,cb)=>r.steps.push([t,cb]);
  const show=el=>{el.hidden=false;playIn(el)};
  const status=s=>$('#chatStatus').textContent=s;
  const from=$('.from',box),reply=$('.reply',box);
  from.hidden=reply.hidden=true;
  answer.forEach(el=>el.hidden=true);
  playIn($('.question',box));
  const scan=r.scan=document.createElement('div');
  scan.className='scan';
  from.before(scan);
  if(n===0){
    prepareProgress();
    scan.innerHTML='<p hidden>'+tr('我先看看你最近的 <b>200 条收藏</b>，核对店名和地址，再查卫生记录。','Let me go through your last <b>200 saves</b>, match names and addresses, then look up the inspections.')+'</p>'+
      '<div hidden class="connecting"></div><div hidden class="progress" aria-hidden="true"><span>'+tr('正在整理收藏','Sorting your saves')+'</span><b><span id="tally">0</span> / 200</b><i></i></div>'+
      '<ol>'+matchedStores()+'</ol><div hidden class="checking">'+tr('正在核对 3 家店的县检查报告…','Checking county reports for 3 places…')+'</div>';
    const intro=$('p',scan),linkState=$('.connecting',scan),meter=$('.progress',scan);
    r.counter=$('#tally',meter);
    at(760,()=>{show(intro);status(intro.textContent)});
    at(2460,()=>{linkState.innerHTML=icon('book')+tr('正在连接小红书…','Connecting to RedNote…');show(linkState);status(linkState.textContent)});
    at(3950,()=>{
      linkState.innerHTML=icon('check')+tr('已连接小红书 · 模拟授权','RedNote connected · just pretending');
      show(meter);status(tr('正在整理最近 200 条收藏','Going through the last 200 saves'));countUp(r)
    });
    $$('li',scan).forEach((el,i)=>{el.hidden=true;at(4870+i*1130,()=>show(el))});
    at(7700,()=>{
      r.count=200;stopCounter(r);$('i',meter).style.transform='scaleX(1)';
      $('span',meter).textContent=tr('已整理收藏','All sorted');show($('.checking',scan));status(tr('找到 3 家店，正在核对检查报告。','Found 3 places. Checking their inspection reports.'))
    });
  }else{
    // Each query is shown while it runs and then with what it found.
    scan.innerHTML='<ol class="steps">'+lookups[n].map(([doing])=>'<li hidden class="running"><i class="spin" aria-hidden="true"></i><span>'+doing+'</span></li>').join('')+'</ol>';
    $$('li',scan).forEach((el,i)=>{
      const [doing,found]=lookups[n][i];
      at(560+i*1050,()=>{show(el);status(tr('正在'+doing,doing))});
      at(560+i*1050+800,()=>{el.className='';el.innerHTML=stepDone(doing,found);playIn(el.lastElementChild)});
    });
  }
  let next=n?560+lookups[n].length*1050+350:10100;
  // The finished steps fold into one line above the answer.
  at(next-300,()=>{
    scan.style.overflow='hidden';
    scan.animate([{height:scan.offsetHeight+'px',opacity:1},{height:'46px',opacity:0}],{duration:260,easing:'cubic-bezier(.22,1,.36,1)',fill:'forwards'});
  });
  at(next,()=>{scan.remove();show(from)});
  next+=260;
  answer.forEach((el,i)=>{
    const text=el.textContent,pieces=streamPieces(el);
    at(next,()=>{if(!i)reply.hidden=false;el.hidden=false;status(text)});
    for(const piece of pieces){
      at(next,()=>showPiece(piece));
      next+=piece.matches('a,button')?120:Math.min(tr(90,46),tr(26,11)*piece.textContent.length);
    }
    next+=320;
  });
  r.frame=requestAnimationFrame(tick);
}
tell(0,false);
const revealChat=new IntersectionObserver(entries=>{
  for(const entry of entries){
    if(!entry.isIntersecting||entry.intersectionRatio<.22)continue;
    revealChat.disconnect();tell(scene);break
  }
},{threshold:.22});
if(!reduced.matches)revealChat.observe(thread);
$$('.scenes button').forEach((b,n)=>b.onclick=()=>{revealChat.disconnect();tell(n)});
$('#replay').onclick=()=>{revealChat.disconnect();if(playback)finish();else tell(scene)};
$('#holdChat').onclick=()=>{if(playback){playback.manual=!playback.manual;setPaused(playback.manual)}};
let offScreen=false;
function syncPlayback(){if(playback)setPaused(playback.manual||offScreen||document.hidden)}
new IntersectionObserver(([e])=>{offScreen=!e.isIntersecting;syncPlayback()}).observe(thread);
document.addEventListener('visibilitychange',syncPlayback);
reduced.addEventListener('change',()=>{
  if(reduced.matches){revealChat.disconnect();tell(scene,false)}
  else{$('#replay').hidden=false;$('#replay').innerHTML=icon('clock')+tr('重播','Replay')}
});

const phoneMap=new DemoMap('#phoneMap',{simple:true,anchor:.23,scale:2.6,select:()=>$('#phoneSheet .flip').click()});
const mapAreas={
  bay: {label:tr('湾区','Bay Area'),sample:GM,url:live},
  seattle: {label:tr('西雅图','Seattle'),sample:village,url:seattleLive}
};
const appName=tr('饭前查','ForkCheck');
const addHome=()=>tr('添加到主屏幕',ios?'Add to Home Screen':'Add to Home screen');
let ios=true,renderGuide;
function chooseCity(b) {
  choose($('#mapArea'),b);
  const area=b.dataset.area;
  $('#phone').dataset.area=area;
  const waiting=area==='seattle'&&!seattleReady,{label:city,url}=mapAreas[area];
  $('.phoneLink').hidden=waiting;
  $('#cityPreview').hidden=!waiting;
  $$('.phoneLink a').forEach(a=>a.href=url);
  $('.phoneLink .link').innerHTML=tr('打开'+city+'地图','Open the '+city+' map')+icon('out');
  $('.qr img').src='assets/'+(area==='seattle'?'qr-seattle':'qr')+'.svg';
  $('.qr img').alt=tr(city+'地图二维码','QR code for the '+city+' map');
  $('#copyCity').textContent=tr('复制地址','Copy address');
  if($('.connect').dataset.panel==='skill')installLink(area);
  phone($('#platform [aria-pressed=true]'),$('.device').dataset.mode);
}
$$('#mapArea button').forEach(b=>b.onclick=()=>chooseCity(b));
function goStep(n){
  deviceMode(['browser','menu','home'][n-1]);
}
function guide(mode){
  const {sample,label:city,url}=mapAreas[$('#mapArea [aria-pressed=true]').dataset.area];
  const mapLink=sample.king&&!seattleReady?'<button class="inline" data-demo="village">'+tr('西雅图地图预览','a preview of the Seattle map')+'</button>':'<a class="inline" href="'+url+'" rel="noopener" target="_blank">'+tr(city+'地图','the '+city+' map')+'</a>';
  const items=ios?[
    {title:tr('分享','Share'),html:tr('用 Safari 或 Chrome 打开'+mapLink+'，点<span class="unbroken">「分享」'+icon('share')+'。</span>没看到就先点「⋯」。','Open '+mapLink+' in Safari or Chrome and tap <span class="unbroken">Share'+icon('share')+'.</span> Can’t see it? Tap ⋯ first.')},
    {title:tr('添加','Add'),html:tr('往下找到「添加到主屏幕」，点开后再点「添加」。','Scroll down to Add to Home Screen and tap it. Name it whatever you like, then tap Add.')},
    {title:tr('打开','Open'),html:tr('回到主屏幕，点「饭前查」。','Back on your home screen, tap the green magnifier.')}
  ]:[
    {title:tr('菜单','Menu'),html:tr('用 Chrome 打开'+mapLink+'，点右上角的<span class="unbroken">菜单'+icon('dots')+'。</span>','Open '+mapLink+' in Chrome and tap the <span class="unbroken">menu'+icon('dots')+'</span> at the top right.')},
    {title:tr('添加','Add'),html:tr('选「添加到主屏幕」，再按提示安装或创建快捷方式。','Pick Add to Home screen, then follow the prompts to install it or create a shortcut.')},
    {title:tr('打开','Open'),html:tr('回到主屏幕，点「饭前查」。','Back on your home screen, tap the green magnifier.')}
  ];
  const active=mode==='browser'?1:['menu','confirm'].includes(mode)?2:3;
  if(renderGuide)renderGuide({active,items});
  else $('#steps').innerHTML=items.map(({html,title},i)=>'<li><button type="button" class="stepJump" data-jump="'+(i+1)+'" '+(active===i+1?'aria-current="step"':'')+'>'+title+'</button>'+tr('　',' ')+html+'</li>').join('');
}
function deviceMode(mode,focus=false){
  const demo=$('.device');
  demo.dataset.mode=mode;
  const menu=mode==='menu',confirm=mode==='confirm',shortcut=mode==='home',app=mode==='app';
  $('.sharePanel').hidden=!menu;
  $('#confirmPanel').hidden=!confirm;
  $('.shortcut').hidden=!shortcut;
  $('.inside').inert=shortcut||menu||confirm;
  $('#osBar').inert=menu||confirm;
  $('#osBar').hidden=app||shortcut;
  $('#phoneTip').textContent=menu?tr('点「添加到主屏幕」继续。','Tap '+addHome()+'.'):confirm?tr('确认名称，点「添加」。','Check the name and tap Add.'):shortcut?tr('点绿色图标，打开示例地图。','Tap the green icon to open the sample map.'):app?tr('试试上下拖动或左右翻卡。','Try dragging it up and down, or flipping the card.'):mode==='tab'?tr('快捷方式也可能在浏览器中打开。','A shortcut may also open in your browser.'):ios?tr('点分享图标。','Tap the share icon.'):tr('点右上角菜单。','Tap the menu at the top right.');
  guide(mode);
  phoneMap.draw();
  const node=menu?$('.sharePanel'):confirm?$('#confirmPanel'):shortcut?$('#launch'):app?$('.inside'):null;
  if(node)playIn(node);
  if(focus)$(menu?'#tryShortcut':confirm?'#confirmAdd':shortcut?'#launch':app?'#phoneSheet button':'#osMenu')?.focus({preventScroll:true});
}
function phone(button,step='browser') {
  const {sample,url}=mapAreas[$('#mapArea [aria-pressed=true]').dataset.area];
  $('#osBar span').textContent=url.replace('https://','');
  choose($('#platform'),button);
  ios=button.dataset.os==='ios';
  $('.device').classList.toggle('android',!ios);
  $('#osMenu').innerHTML=icon(ios?'share':'dots');
  $('#osMenu').setAttribute('aria-label',ios?tr('演示分享菜单','Sample share menu'):tr('演示 Chrome 菜单','Sample Chrome menu'));
  $('#tryShortcut').innerHTML=icon('add')+addHome()+icon('right');
  $('#openAppRow').hidden=!ios;
  $('#openAsApp').checked=true;
  $('#shortcutName').value=appName;
  $('#launch span').textContent=appName;
  phoneMap.opts.anchor=.23;
  detail($('#phoneSheet'),sample,viewMode,mode=>phoneMap.set([sample],sample,mode),true);
  $('#phoneSheet').scrollTop=0;
  phoneMap.set([sample],sample,viewMode);
  deviceMode(step);
}
function installLink(area){
  const a=$('#install .inline'),preview=area==='seattle'&&!seattleReady;
  a.textContent=preview?tr('看西雅图预览（尚未上线）','See the Seattle preview (not live yet)'):tr('直接打开'+mapAreas[area].label+'地图','Open the '+mapAreas[area].label+' map');
  a.href=preview?'#phone':mapAreas[area].url;
  a.target=preview?'_self':'_blank';
  a.onclick=preview?()=>chooseCity($('#mapArea [data-area=seattle]')):null;
}
function trySeattle(){
  deviceMode('browser');
  $('.device').scrollIntoView({block:'center',behavior:reduced.matches?'instant':'smooth'});
  $('#osMenu').focus({preventScroll:true});
}
$('#trySeattle').onclick=trySeattle;
$('#phone .copyBlock').addEventListener('click',e=>{
  if(e.target.closest('[data-demo]'))trySeattle();
  const next=e.target.closest('[data-jump]');
  if(next){const n=Number(next.dataset.jump);goStep(n);$('#steps [data-jump="'+n+'"]')?.focus({preventScroll:true})}
});
$('#copyCity').onclick=async()=>{
  try{await navigator.clipboard.writeText(seattleLive);$('#copyCity').textContent=tr('已复制','Copied')}
  catch{
    const range=document.createRange();range.selectNodeContents($('#cityPreview code'));
    const sel=window.getSelection();sel.removeAllRanges();sel.addRange(range);
    $('#copyCity').textContent=tr('已选中，请复制','Selected, now copy it')
  }
};
$('#osMenu').onclick=()=>deviceMode('menu',true);
function dismissMenu(){
  deviceMode($('.device').dataset.mode==='confirm'?'menu':'browser',true);
}
$('#dismiss').onclick=$('#cancelAdd').onclick=dismissMenu;
$('.device').onclick=e=>{
  if(e.target===e.currentTarget&&['menu','confirm'].includes(e.currentTarget.dataset.mode))dismissMenu();
};
$('.device').onkeydown=e=>{
  if(e.key==='Escape'&&['menu','confirm'].includes(e.currentTarget.dataset.mode))dismissMenu();
};
$('#tryShortcut').onclick=()=>deviceMode('confirm',true);
$('#confirmPanel').onsubmit=e=>{
  e.preventDefault();
  $('#launch span').textContent=$('#shortcutName').value.trim()||appName;
  deviceMode('home',true);
};
$('#launch').onclick=()=>deviceMode(ios&&$('#openAsApp').checked?'app':'tab',true);
$('#restart').onclick=()=>phone($('#platform [aria-pressed=true]'));
$$('#platform button').forEach(b=>b.onclick=()=>phone(b));
viewers.push(m=>$('#phoneSheet').follow(m),m=>dialog.open&&$('#recordSheet').follow(m));
phone($('#platform [data-os='+(/Android/i.test(navigator.userAgent)?'android':'ios')+']'));
$$('.switch').forEach(rubberSwitch);
const enhance=async()=>{
  if(!await prepareProgress())return;
  if(window.connectMotion)for(const group of $$('.rail'))group.moveSelection=window.connectMotion(group);
  if(window.mountGuide){
    renderGuide=window.mountGuide($('#guideSteps'),goStep);
    guide($('.device').dataset.mode);
    $('#guideSteps').hidden=false;
    $('#steps').hidden=true;
    $('#steps').replaceChildren();
  }
};
const nearGuide=new IntersectionObserver(entries=>{
  if(entries.some(entry=>entry.isIntersecting)){nearGuide.disconnect();enhance()}
},{rootMargin:'280px'});
for(const el of [$('#branchList'),$('#view'),$('#phone'),$('#install')])nearGuide.observe(el);
$('.seattleNote').hidden=seattleReady;
$('.actions .second').hidden=!seattleReady;
const initial=new URLSearchParams(location.search);
if(initial.get('area')==='seattle')chooseCity($('#mapArea [data-area=seattle]'));
function setup(button) {
  choose($('#protocol'),button);
  const skill=button.dataset.tech==='skill';
  const area=$('.areas [aria-pressed=true]').dataset.area;
  const region=area==='bay'?'bay-area':'seattle';
  const content=$('#copyText');
  $('.connect').dataset.panel=button.dataset.tech;
  $('.areas').hidden=skill;
  $('#setup').textContent=skill?
    tr('把这句话发给你的 AI 助手。它得支持 Skill，能跑 Python，还要能联网查县政府的公开数据。','Send this to your AI assistant. It has to support Skills, run Python and be able to reach the counties’ public data online.'):
    tr('选好地区，把这三行贴进终端。电脑上要先有 Git、Python 3.11+ 和 uv。跑完再照着说明，把它接到你用的助手里。','Pick a region and paste these three lines into a terminal. You’ll need Git, Python 3.11+ and uv first. After that, follow the guide to hook it up to your assistant.');
  $('#docs').href=repo+(skill?'#安装-skill':'#安装-mcp');
  installLink(skill?$('#mapArea [aria-pressed=true]').dataset.area:area);
  $('#copy span').textContent=skill?tr('复制提示词','Copy prompt'):tr('复制命令','Copy commands');
  $('#copyStatus').textContent='';
  content.setAttribute('aria-label',skill?tr('发给助手的消息','Message for your assistant'):tr('终端命令','Terminal commands'));
  if(skill){
    const address=document.createElement('span');
    address.textContent=repo;
    content.replaceChildren(tr('帮我装一下这个仓库里的 restaurant-health-inspection Skill，以后我想用它查餐厅的卫生记录。','Please install the restaurant-health-inspection Skill from this repo. I want to use it to look up restaurant health inspections.')+'\n',address);
    return;
  }
  // Shell prompts are decorative. Keep real newline characters for clipboard fallback.
  const commands=[
    'git clone '+repo+'.git &&',
    'cd bay-area-food-health-inspect &&',
    'uv sync --locked --directory '+region+'-food-health-inspect-mcp'
  ];
  content.replaceChildren();
  for(const line of commands){
    const el=document.createElement('span');
    const cmd=document.createElement('b');
    const end=line.indexOf(' ');
    cmd.textContent=line.slice(0,end);
    const tail=line.match(/[^- ]+ &&$/)?.[0];
    if(tail) {
      const suffix=document.createElement('i');
      suffix.textContent=tail;
      el.append(cmd,line.slice(end,-tail.length),suffix);
    } else el.append(cmd,line.slice(end));
    if(content.childNodes.length)content.append('\n');
    content.append(el);
  }
}
$$('#protocol button').forEach(b=>b.onclick=()=>setup(b));
$$('.areas button').forEach(b=>b.onclick=()=>{choose($('.areas'),b);setup($('#protocol [data-tech=mcp]'))});
if(initial.get('area')==='seattle')choose($('.areas'),$('.areas [data-area=seattle]'));
setup(initial.get('setup')==='mcp'?$('#protocol [data-tech=mcp]'):$('#protocol [data-tech=skill]'));
$('#copy').onclick = async () => {
  const node = $('#copyText');
  const value = node.textContent;
  let copied = false;
  try { await navigator.clipboard.writeText(value); copied = true; }
  catch {
    const range = document.createRange();
    range.selectNodeContents(node); const sel = window.getSelection();
    sel.removeAllRanges(); sel.addRange(range);
    try { copied = document.execCommand('copy'); } catch {}
    if (copied) sel.removeAllRanges();
  }
  if (value === node.textContent) $('#copyStatus').textContent = copied ? tr('已复制','Copied') : tr('文字已选中，请手动复制。','Text selected. Please copy it yourself.');
};

// Reflect the chapter at reading height in the sticky navigation.
const chapters = $$('nav a');
const sections = chapters.map(a=>$(a.hash));
function followChapter() {
  const focus = window.innerHeight * .3;
  const active = sections.findIndex(node=>{
    const rect = node.getBoundingClientRect();
    return rect.top<=focus && rect.bottom>focus;
  });
  chapters.forEach((a,i)=>{
    if (i===active && !a.hasAttribute('aria-current')) a.setAttribute('aria-current','location');
    if (i!==active && a.hasAttribute('aria-current')) a.removeAttribute('aria-current');
  });
}
window.addEventListener('scroll',followChapter,{passive:true});
window.addEventListener('resize',followChapter);
followChapter();

for(const b of $$('[data-lang-switch]'))b.onclick=()=>switchLang(tr('en','zh'));
restorePlace();
