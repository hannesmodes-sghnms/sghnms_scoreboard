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
