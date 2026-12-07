// IndexedDB stores File blobs and order atomically per session, never in the app cache.
const DB='sghnms:scoreboard:media:v1', STORE='playlists';
export const MAX_FILES=100, MAX_BYTES=256*1024*1024;
export function validateMedia(files){
  if(!Array.isArray(files)||files.length>MAX_FILES||files.some(f=>!(f instanceof File)||! /^(image|video)\//.test(f.type)||f.size<=0)||files.reduce((s,f)=>s+f.size,0)>MAX_BYTES)throw Error('Medienlimit: 100 Dateien / 256 MiB pro Session; nur Bilder und Videos.');
  return files;
}
function openDb(){
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open(DB,1);
    req.onupgradeneeded=()=>req.result.createObjectStore(STORE);
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
    req.onblocked=()=>reject(Error('Medienspeicher blockiert'));
  });
}
async function transaction(id,mode,operation){
  const db=await openDb();
  try{return await new Promise((resolve,reject)=>{
    const tx=db.transaction(STORE,mode), req=operation(tx.objectStore(STORE),id);
    tx.oncomplete=()=>resolve(req.result);
    tx.onabort=tx.onerror=()=>reject(tx.error||req.error||Error('Medienspeicher fehlgeschlagen'));
  });}finally{db.close();}
}
export async function readMedia(id){return validateMedia((await transaction(id,'readonly',(s,k)=>s.get(k)))??[]);}
export async function writeMedia(id,files){
  validateMedia(files);
  await transaction(id,'readwrite',(s,k)=>files.length?s.put(files,k):s.delete(k));
}
