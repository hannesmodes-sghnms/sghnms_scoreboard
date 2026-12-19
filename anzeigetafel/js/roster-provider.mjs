export function rosterRows(rows){
 if(!Array.isArray(rows))throw Error('Invalid roster');
 const seen=new Set();
 return rows.filter(p=>p&&typeof p.id==='string'&&p.id&&typeof p.name==='string'&&p.name.trim()&&p.name.length<=150&&!seen.has(p.id)&&seen.add(p.id)).map(p=>({id:p.id,name:p.name.trim(),number:Number.isInteger(p.number)&&p.number>=0&&p.number<=999?p.number:null})).sort((a,b)=>(a.number??1000)-(b.number??1000)||a.name.localeCompare(b.name,'de'));
}
export function rosterForTeam(snapshot,teamId){
 if(!teamId||snapshot?.schemaVersion!==1)return [];
 return rosterRows(snapshot.teams?.[teamId]??[]);
}
export function validateMatchRoster(payload,matchId,teamId){
 if(payload?.matchId!==matchId||payload?.teamId!==teamId||payload?.source!=='match')throw Error('Wrong match roster');
 const rows=rosterRows(payload.players);
 if(!rows.length)throw Error('Spielkader noch nicht verfügbar');
 return rows;
}
