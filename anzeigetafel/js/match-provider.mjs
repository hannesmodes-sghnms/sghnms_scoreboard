// Read-only fixture data. Session state is never changed by data refresh.
export function berlinToday(now=new Date()){
  return new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
}
export function venueKey(v){
  if(v?.id)return 'id:'+v.id;
  const name=String(v?.name||'').trim().toLocaleUpperCase('de-DE'),address=String(v?.address||'').trim().toLocaleUpperCase('de-DE');
  return name?'name:'+name+'|'+address:'unknown';
}
export function validateFixtures(payload){
  if(payload?.schemaVersion!==1||typeof payload.generatedAt!=='string'||!Number.isFinite(Date.parse(payload.generatedAt))||!Array.isArray(payload.matches))throw Error('Ungültiger Spielplan');
  const seen=new Set();
  for(const m of payload.matches){
    if(typeof m?.matchId!=='string'||!/^\d+$/.test(m.matchId)||seen.has(m.matchId)||!m.home||!m.away||!m.venue||!m.status)throw Error('Ungültige Spiel-ID oder Datenstruktur');
    if(m.localDate!==null&&!/^\d{4}-\d{2}-\d{2}$/.test(m.localDate))throw Error('Ungültiges Datum');
    if(m.localTime!==null&&!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(m.localTime))throw Error('Ungültige Uhrzeit');
    if(!['home','away',null].includes(m.ownSide)||m.rules!==null&&(!Number.isInteger(m.rules?.halfMinutes)||m.rules.halfMinutes<1||m.rules.halfMinutes>60||m.rules.periodCount!==2))throw Error('Ungültige Spielregeln');
    seen.add(m.matchId);
  }
  return payload;
}
export function fixturesFor(payload,{date=berlinToday(),venue='all',homeOnly=true}={}){
  return payload.matches.filter(m=>m.localDate===date&&(venue==='all'||venueKey(m.venue)===venue)&&(!homeOnly||m.ownSide==='home')).sort((a,b)=>(a.localTime||'99:99').localeCompare(b.localTime||'99:99')||a.matchId.localeCompare(b.matchId));
}
// The venue dropdown uses the same date and home/away scope as the fixture list,
 // without applying the current venue selection to itself.
export function venuesFor(payload,{date=berlinToday(),homeOnly=true}={}){
  const venues=new Map();
  for(const m of fixturesFor(payload,{date,homeOnly,venue:'all'})){
    venues.set(venueKey(m.venue),m.venue?.name||'Halle unbekannt');
  }
  return [...venues.entries()].sort((a,b)=>a[1].localeCompare(b[1],'de'));
}
export function canSelect(m){
  return !!m && !!m.home?.name && !!m.away?.name && !['cancelled','postponed','finished','live'].some(k=>m.status?.[k]===true);
}
// The board shows the official fixture team name, never an internal SG team alias.
export function displayName(m,side){
  return m[side]?.name|| (side==='home'?'Heim':'Gast');
}
// Keep the alias in the match picker to distinguish our age groups and squads.
export function fixtureLabel(m,side){
  const n=displayName(m,side);
  return m.ownSide===side&&m.sgTeamLabel&&!n.toLocaleLowerCase('de-DE').endsWith(m.sgTeamLabel.toLocaleLowerCase('de-DE'))?n+' · '+m.sgTeamLabel:n;
}
export function clubLogo(manifest,clubId){
  if(typeof clubId!=='string'||!/^[a-z0-9]+$/i.test(clubId))return '';
  const row=manifest?.clubs?.[clubId];
  const a=row?.asset;
  // Only trusted local asset paths from the published manifest, never external URLs.
  if(typeof a!=='string'||!/^assets\/club-logos\/(overrides|raw)\/[a-z0-9]+\.(png|jpe?g|webp|svg)$/i.test(a))return '';
  if(a.split('/').at(-1).split('.')[0]!==clubId)return '';
  return a;
}
export async function fetchFixtureSnapshot(url,{fetcher=fetch,storage=localStorage}={}){
  const key='sghnms:scoreboard:v1:fixtures-cache';
  try {
    const res=await fetcher(url,{cache:'no-cache',credentials:'same-origin',signal:AbortSignal.timeout(6000)});
    if(!res.ok)throw Error('Spielplan nicht erreichbar');
    const data=validateFixtures(await res.json());
    try{storage.setItem(key,JSON.stringify(data));}catch{}
    return {data,cached:false};
  }catch(error){
    try{const data=validateFixtures(JSON.parse(storage.getItem(key)));return {data,cached:true};}catch{throw error;}
  }
}

// Deliberate fixed historical fixture, never dependent on a rolling schedule.
export const TEST_FIXTURE=Object.freeze({"matchId":"509830","localDate":"2026-11-22","localTime":"13:00","venue":{"id":null,"name":"PESTALOZZI-SCHULE","address":"AM KAMP 5, 24536 NEUMÜNSTER"},"status":{"finished":true,"live":false,"cancelled":false,"postponed":false},"competition":"Kreisoberliga wE Neumünster","competitionScope":"league","home":{"teamId":"87110","clubId":"1yrb3n9","name":"SG HANDBALL NEUMÜNSTER II"},"away":{"teamId":"82491","clubId":"0vigdzt","name":"HSG OHLAU"},"ownSide":"home","ownTeamId":"87110","sgTeamLabel":"WJE 2","rules":{"halfMinutes":20,"periodCount":2,"twoMinutePlayerReduction":false}});
export function pickerFixtures(payload,filters){
 return [TEST_FIXTURE,...fixturesFor(payload||{matches:[]},filters).filter(m=>m.matchId!==TEST_FIXTURE.matchId)];
}
export function pickerCanSelect(m){return m===TEST_FIXTURE||canSelect(m);}
export function pickerMatch(payload,id){return id===TEST_FIXTURE.matchId?TEST_FIXTURE:payload?.matches.find(m=>m.matchId===id&&canSelect(m))||null;}
