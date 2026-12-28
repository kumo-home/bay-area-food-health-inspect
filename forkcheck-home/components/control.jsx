import {createRoot} from 'react-dom/client';
import {springValue} from 'motion';
import CountUp from './CountUp.jsx';
import Stepper, {Step} from './Tutorial.jsx';

window.mountCollectionCount = (host,start,duration)=>{
 const root=createRoot(host);
 root.render(<CountUp from={start} to={200} mode="count" trigger="load" duration={duration} easing="linear"/>);
 return ()=>root.unmount();
};
window.mountGuide=(host,go)=>{
 const root=createRoot(host);
 return ({active,items})=>{
   root.render(<Stepper frame={false} step={active} onStepChange={go} width="100%" showFooter={false} transition="slide">
     {items.map(({title,html})=><Step key={title} title={title}><div className="stepText" dangerouslySetInnerHTML={{__html:html}} /></Step>)}
   </Stepper>)
 }
};
// Retarget the two running springs on each selection.
window.connectMotion=(group)=>{
 const selected=()=>group.querySelector('button[aria-pressed=true]');
 const runner=document.createElement('i');
 runner.className='runner';runner.ariaHidden='true';
 const x=springValue(0,{stiffness:520,damping:39,mass:.82,restDelta:.02});
 const width=springValue(0,{stiffness:520,damping:39,mass:.82,restDelta:.02});
 const paint=()=>{runner.style.transform='translate3d('+x.get()+'px,0,0)';runner.style.width=width.get()+'px'};
 x.on('change',paint);width.on('change',paint);
 const reduce=matchMedia('(prefers-reduced-motion: reduce)');
 const place=jump=>{
   const btn=selected();
   if(!btn||!btn.offsetWidth)return;
   if(!runner.isConnected){group.appendChild(runner);jump=true}
   const a=btn.getBoundingClientRect(),b=group.getBoundingClientRect();
   const op=jump||reduce.matches?'jump':'set';
   x[op](a.left-b.left);width[op](a.width);paint();
 };
 const reflow=()=>place(true);
 const resize=new ResizeObserver(reflow);resize.observe(group);
 group.querySelectorAll('button').forEach(button=>resize.observe(button));
 reduce.addEventListener('change',reflow);
 reflow();
 return ()=>place(false);
};
