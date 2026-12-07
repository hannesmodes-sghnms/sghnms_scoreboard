export function validateSponsorPlaylist(value){
  if(value?.schemaVersion!==1||typeof value.version!=='string'||!/^[a-f0-9]{16,64}$/.test(value.version)||!Array.isArray(value.slides)||value.slides.length<1||value.slides.length>200)throw Error('Ungültige Sponsorenplaylist');
  const seen=new Set();
  for(const x of value.slides){
    if(typeof x?.src!=='string'||!/^assets\/sponsors\/slide-\d{2,3}\.webp$/.test(x.src)||seen.has(x.src)||!Number.isInteger(x.seconds)||x.seconds<1||x.seconds>600||!/^[a-f0-9]{64}$/.test(x.sha256||''))throw Error('Ungültige Sponsorenfolie');
    seen.add(x.src);
  }
  validateTeamSponsors(value.teamSponsors??[],seen);
  return value;
}
export function sponsorPreferences(value){
  const seconds=Number(value?.seconds);
  return {enabled:value?.enabled!==false,seconds:Number.isFinite(seconds)&&seconds>=1?Math.max(1,Math.min(600,Math.round(seconds))):10,sound:value?.sound===true,mode:['auto','combined','scoreboard','sponsors'].includes(value?.mode)?value.mode:'auto'};
}
export function displayModeFor(state,hasMedia){
  if(state?.to)return 'combined';
  const cfg=sponsorPreferences(state?.sponsor);
  if(cfg.mode==='scoreboard')return 'scoreboard';
  if(!hasMedia)return 'scoreboard';
  if(cfg.mode==='sponsors')return 'sponsors';
  if(cfg.mode==='combined')return 'combined';
  return state?.hasGame||state?.run||state?.t>0||state?.h?.g>0||state?.g?.g>0||state?.ph>0?'combined':'sponsors';
}

export function validateTeamSponsors(rows,seen=new Set()){
 if(!Array.isArray(rows)||rows.length>300)throw Error('Ungültige Teamsponsoren');
 for(const row of rows){
  if(!/^[a-z0-9][a-z0-9-]{0,79}$/.test(row?.sponsorId||'')||!Array.isArray(row.teamIds)||!row.teamIds.length||new Set(row.teamIds).size!==row.teamIds.length||row.teamIds.some(id=>typeof id!=='string'||!/^\d+$/.test(id))||typeof row.src!=='string'||!/^assets\/sponsors\/teams\/[a-z0-9][a-z0-9-]{0,100}\.webp$/.test(row.src)||seen.has(row.src)||!Number.isInteger(row.seconds)||row.seconds<1||row.seconds>600||!/^[a-f0-9]{64}$/.test(row.sha256||''))throw Error('Ungültige Teamsponsor-Zuordnung');
  seen.add(row.src);
 }
 return rows;
}
export function ownTeamId(match){
 const side=match?.ownSide;
 if(side!=='home'&&side!=='away')return null;
 const id=match?.[side]?.teamId;
 return typeof id==='string'&&/^\d+$/.test(id)?id:null;
}
export function slidesForTeam(defaultSlides,teamSlides,teamId){
 return [...defaultSlides,...teamSlides.filter(row=>teamId!=null&&row.teamIds.includes(teamId))];
}

/** Double-buffered still-image playback. Keep the outgoing image and its
 * object URL until the incoming image is decoded and the fade completes. */
export function createSponsorImagePlayer(images,{duration=500,loadTimeout=12000}={}){
 const slots=images.map(img=>({img,url:null,owned:false,file:null}));
 if(slots.length!==2)throw Error('Two sponsor image buffers required');
 let front=null,pending=null,finishFade=null;
 const abort=()=>new DOMException('Sponsor slide superseded','AbortError');
 function clearSlot(slot){
   slot.img.onload=null;slot.img.onerror=null;
   slot.img.dataset.layer='idle';slot.img.removeAttribute('src');
   if(slot.owned&&slot.url)URL.revokeObjectURL(slot.url);
   slot.url=null;slot.owned=false;slot.file=null;
 }
 function settle(){
   if(pending){const cancel=pending;pending=null;cancel();}
   if(finishFade)finishFade();
 }
 function clear(){settle();for(const slot of slots)clearSlot(slot);front=null;}
 async function show(file,base){
   settle();
   const remote=file.src?new URL('./'+file.src,base).href:null;
   if(front&&(remote?front.url===remote:front.file===file))return;
   const slot=slots.find(s=>s!==front);
   clearSlot(slot);
   slot.file=file;slot.url=remote||URL.createObjectURL(file);slot.owned=!remote;
   slot.img.dataset.layer='loading';
   await new Promise((resolve,reject)=>{
     let done=false;
     const finish=error=>{
       if(done)return;done=true;clearTimeout(timer);
       slot.img.onload=null;slot.img.onerror=null;
       if(pending===cancel)pending=null;
       if(error){clearSlot(slot);reject(error);}else resolve();
     };
     const cancel=()=>finish(abort());
     const timer=setTimeout(()=>finish(Error('Bild konnte nicht rechtzeitig geladen werden')),loadTimeout);
     pending=cancel;
     slot.img.onerror=()=>finish(Error('Bild konnte nicht geladen werden'));
     slot.img.onload=()=>Promise.resolve().then(()=>slot.img.decode?.()).then(()=>{
       if(!slot.img.naturalWidth)throw Error('Bild ohne Bilddaten');
       finish();
     }).catch(finish);
     slot.img.src=slot.url;
   });
   // A newer call may have cleared this buffer before this continuation runs.
   if(slot.file!==file||!slot.url)throw abort();
   if(!front||duration===0||globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches){
     if(front)clearSlot(front);
     front=slot;slot.img.dataset.layer='front';return;
   }
   const outgoing=front;
   await new Promise(resolve=>{
     const finish=()=>{
       clearTimeout(timer);slot.img.removeEventListener('transitionend',onEnd);
       clearSlot(outgoing);front=slot;slot.img.dataset.layer='front';
       if(finishFade===finish)finishFade=null;
       resolve();
     };
     const onEnd=e=>{if(e.target===slot.img&&e.propertyName==='opacity')finish();};
     const timer=setTimeout(finish,duration+100);
     finishFade=finish;
     slot.img.addEventListener('transitionend',onEnd);
     // Commit the transparent layer before animating it to opacity 1.
     void slot.img.offsetWidth;
     slot.img.dataset.layer='entering';
   });
 }
 return {show,clear,hasImage:()=>front!==null};
}
