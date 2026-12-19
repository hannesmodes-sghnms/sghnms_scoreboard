// Discrete presentation event; never inferred from restored or replicated score.
export function isHomeGoal(side,delta,ownSide){return delta>0&&(ownSide==='away'?side==='g':side==='h');}
export function createGoalAnimation({stage,overlay,logo,scorer,now=()=>Date.now(),duration=4000}){
 let timer,seen=new Set(),current=null;
 function stop(){clearTimeout(timer);overlay.hidden=true;stage.classList.remove('goal-active');current=null;}
 return {stop,play(event,logoUrl){
  if(typeof event?.id!=='string'||!/^[a-f0-9-]{36}$/i.test(event.id)||!Number.isFinite(event.at)||event.at>now()+1000||now()-event.at>5000||seen.has(event.id))return false;
  seen.add(event.id);if(seen.size>128)seen.delete(seen.values().next().value);
  stop();current=event.id;
  logo.hidden=!logoUrl;logo.onerror=()=>{logo.hidden=true;};if(logoUrl)logo.src=logoUrl;
  if(scorer){const p=event.scorer;scorer.textContent=typeof p?.name==='string'?((Number.isInteger(p.number)?'#'+p.number+' · ':'')+p.name.slice(0,150)):'';scorer.hidden=!scorer.textContent;}
  overlay.hidden=false;stage.classList.add('goal-active');
  overlay.classList.remove('goal-motion');void overlay.offsetWidth;overlay.classList.add('goal-motion');
  timer=setTimeout(()=>{if(current===event.id)stop();},duration);
  return true;
 }};
}
