// Local session primitives. No shared legacy keys or remote writes.
export function sessionKeys(id) {
  if (typeof id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) throw new Error('Invalid session ID');
  const prefix = 'sghnms:scoreboard:v1:' + id.toLowerCase();
  return Object.freeze({id:id.toLowerCase(), channel:prefix, state:prefix+':state', logo:prefix+':logo:', lock:prefix+':controller', windowName:prefix+':display'});
}
export function resolveSession(href, makeId = () => crypto.randomUUID()) {
  const url = new URL(href);
  const display = url.hash === '#anzeige';
  const id = url.searchParams.get('session');
  if (display && !id) throw new Error('Display requires session');
  const keys = sessionKeys(id || makeId());
  url.searchParams.set('session', keys.id);
  return {keys, display, href:url.href};
}
export function validMessage(message, id) {
  return !!message && typeof message === 'object' && message.version === 1 && message.sessionId === id;
}
export async function acquireController(keys, locks = globalThis.navigator?.locks) {
  if (!locks?.request) throw new Error('Web Locks unavailable; controller disabled');
  let release, ready, reject;
  const acquired = new Promise((resolve, fail) => { ready=resolve; reject=fail; });
  locks.request(keys.lock, {mode:'exclusive',ifAvailable:true}, async lock => {
    if (!lock) { ready(null); return; }
    await new Promise(resolve => { release=resolve; ready(() => release()); });
  }).catch(reject);
  return acquired;
}

// An unconfigured controller starts with the fixture picker. Older manually
// configured sessions may not have hasGame; protect their state as well.
export function shouldOpenNewGame(state,display=false){
  if(display)return false;
  return !Boolean(state?.hasGame||state?.gameKey||state?.matchId||state?.fixture||state?.run||state?.t||state?.ph||state?.h?.g||state?.g?.g||state?.to||state?.pz||state?.log?.length||state?.pen?.h?.length||state?.pen?.g?.length||state?.tc?.h||state?.tc?.g||state?.h?.autoName||state?.g?.autoName||state?.h?.l||state?.g?.l||state?.h?.hidden||state?.g?.hidden||(state?.h?.n&&state.h.n!=='Heim')||(state?.g?.n&&state.g.n!=='Gast'));
}
