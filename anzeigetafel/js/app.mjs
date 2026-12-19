
import {resolveSession,acquireController,validMessage,shouldOpenNewGame} from './session.mjs';
import {httpsLogoUrl} from './logo-override.mjs';
import {validateSponsorPlaylist, sponsorSlideDelay, displayModeFor,ownTeamId,slidesForTeam,createSponsorImagePlayer} from './sponsor-player.mjs';
import {berlinToday,venuesFor,fixturesFor,canSelect,TEST_FIXTURE,pickerFixtures,pickerCanSelect,pickerMatch,displayName,fixtureLabel,clubLogo,fetchFixtureSnapshot} from './match-provider.mjs';
import {setupOffline} from './offline.mjs';
import {isHomeGoal,createGoalAnimation} from './goal-animation.mjs';
import {rosterForTeam,validateMatchRoster} from './roster-provider.mjs';
const gate=document.getElementById('session-gate');
let session;
try { session=resolveSession(location.href); history.replaceState(null,'',session.href); }
catch(e){ gate.textContent='Ungültige Session: '+e.message; throw e; }
const {keys}=session;
const isD=session.display;
let release;
if (!isD) {
  try { release=await acquireController(keys); if (!release) throw Error('Diese Session wird bereits von einem anderen Bedienpult gesteuert.'); }
  catch(e){gate.textContent=e.message+' – Neues Spielpult über die URL ohne session öffnen.';throw e;}
}
gate.textContent=isD?'Anzeige':'Session '+keys.id.slice(0,8)+' · Entwicklungsvorschau, nicht für offiziellen Spielbetrieb';
if(isD) gate.hidden=true;
const envelope=data=>({...data,version:1,sessionId:keys.id});
const accept=d=>validMessage(d,keys.id);
const KEY = keys.state, LK = keys.logo, PH = ['1. Halbzeit', 'Halbzeitpause', '2. Halbzeit', 'Verlängerung', 'Spielende'];
const BALL = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" fill="none" stroke="#fff" stroke-width="4"><circle cx="50" cy="50" r="44"/><path d="M50 6c-20 25-20 63 0 88M50 6c20 25 20 63 0 88M8 36c28 10 56 10 84 0M8 64c28-10 56-10 84 0"/></svg>');

const D0 = {
  h: { n: 'Heim', l: '', g: 0 },
  g: { n: 'Gast', l: '', g: 0 },
  half: 30, t: 0, ts: 0, run: false, ph: 0,
  to: null, tc: { h: 0, g: 0 }, pen: { h: [], g: [] },
  log: [], snd: { c: 1, d: 1 }, kbd: 1, bp: null, pm: 10, pz: null, lv: 0,
  hasGame:false
};

let S = load(), ac, lb = S.bp ? S.bp.n : 0, DL = { h: '', g: '' }, dlv = -1, sentLv = -1, lastP = 0, dw = null, lastRx = 0, lastReq = 0;
const $ = id => document.getElementById(id), p2 = n => String(n).padStart(2, '0');
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fmt = (ms, dn) => {
  const s = Math.max(0, dn ? Math.ceil(ms / 1000) : Math.floor(ms / 1000));
  return p2(Math.floor(s / 60)) + ':' + p2(s % 60);
};
const bc = window.BroadcastChannel ? new BroadcastChannel(keys.channel) : null;

/* Central, read-only sponsor playlist, with optional team-specific slides. */
let standardSlides=[], teamSlides=[], sponsorFiles=[], sponsorIndex=0;
let sponsorTimer=null, sponsorVersion=0, sponsorSignature='', standardLoad=null;
const sponsorImages=isD?createSponsorImagePlayer([$('sponsor-image'),$('sponsor-image-next')]):null;
let roster=[],rosterSource='',rosterGame=null,rosterRequest=0,pendingGoal=null;
function rosterStatus(text){$('roster-status').textContent=text;}
function sendGoal(scorer=null){
 const pending=pendingGoal;pendingGoal=null;$('scorer-panel').close();
 if(!pending||pending.game!==S.gameKey||S.to||S.ph===1||S.ph===4)return;
 const msg=envelope({goalEvent:{id:crypto.randomUUID(),at:Date.now(),scorer:scorer?{name:scorer.name,number:scorer.number}:null}});
 try{bc?.postMessage(msg);}catch{}try{if(dw&&!dw.closed)dw.postMessage(msg,location.origin);}catch{}
}
function chooseGoal(){
 if(pendingGoal)sendGoal();
 pendingGoal={game:S.gameKey};
 if(!roster.length||!S.ownSide){sendGoal();return;}
 const list=$('scorer-list');list.replaceChildren();
 for(const player of roster){const b=document.createElement('button');b.type='button';b.textContent=(player.number===null?'':('#'+player.number+' · '))+player.name;b.onclick=()=>sendGoal(player);list.append(b);}
 $('scorer-panel').showModal();
}
async function loadTeamRoster(){
 const game=S.gameKey,team=S.ownTeamId,request=++rosterRequest;
 roster=[];rosterSource='';rosterGame=game;pendingGoal=null;$('scorer-panel').close();
 $('fetch-match-roster').disabled=true;
 rosterStatus(team?'Mannschaftskader wird geladen …':'Kein SG-Team ausgewählt');
 if(!team)return;
 try{const r=await fetch(new URL('./data/scoreboard-rosters.json',location.href),{signal:AbortSignal.timeout(6000)});if(!r.ok)throw Error('Kader fehlt');const rows=rosterForTeam(await r.json(),team);
 if(request!==rosterRequest||S.gameKey!==game)return;roster=rows;rosterSource='team';rosterStatus(rows.length?'Mannschaftskader · '+rows.length+' Spieler':'Kein Mannschaftskader verfügbar');}
 catch{if(request===rosterRequest)rosterStatus('Mannschaftskader nicht verfügbar');}
 finally{if(request===rosterRequest)$('fetch-match-roster').disabled=!S.matchId;}
}
async function fetchMatchRoster(){
 const game=S.gameKey,match=S.matchId,team=S.ownTeamId,request=++rosterRequest;
 if(!match||!team)return;
 const button=$('fetch-match-roster');button.disabled=true;
 rosterStatus('Spielkader wird abgerufen …');
 try{
 const cfg=await fetch(new URL('./data/scoreboard-roster-api.json',location.href),{cache:'no-store',signal:AbortSignal.timeout(5000)});if(!cfg.ok)throw Error('Live-Dienst nicht eingerichtet');
 const {baseUrl}=await cfg.json();const url=new URL(baseUrl);if(url.protocol!=='https:')throw Error('Invalid API');
 if(!url.pathname.endsWith('/'))url.pathname+='/';
 const response=await fetch(new URL('rosters/matches/'+encodeURIComponent(match),url),{credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(8000)});
 if(!response.ok)throw Error('API HTTP '+response.status);
 const rows=validateMatchRoster(await response.json(),match,team);
 if(request!==rosterRequest||S.gameKey!==game)return;roster=rows;rosterSource='match';rosterStatus('Spielkader · '+rows.length+' Spieler');
 }catch(error){if(request===rosterRequest)rosterStatus('Spielkader nicht verfügbar ('+(error.name==='TimeoutError'?'Zeitüberschreitung':error.message==='Failed to fetch'?'Netzwerk/CORS':error.message)+') · '+(roster.length?(rosterSource==='match'?'bisheriger Spielkader':'Mannschaftskader')+' bleibt aktiv':'Tor ohne Spieler möglich'));}
 finally{if(request===rosterRequest)button.disabled=false;}
}
let sgGoalLogo='';
const goalAnimation=isD?createGoalAnimation({stage:$('sponsor-stage'),overlay:$('goal-overlay'),logo:$('goal-logo'),scorer:$('goal-scorer')}):null;
function playGoal(event){if(isD&&!S.to&&S.ph!==1&&S.ph!==4)goalAnimation.play(event,sgGoalLogo);}
if(isD)void fetch(new URL('./data/club-logos.json',location.href),{cache:'no-cache'}).then(r=>r.ok?r.json():null).then(m=>{sgGoalLogo=clubLogo(m,'1yrb3n9');}).catch(()=>{});
function sponsorList(){
  $('sponsor-list').textContent=standardSlides.length?standardSlides.length+' zentrale SG-Sponsorenfolien · Teamsponsoren: '+teamSlides.filter(x=>x.teamIds.includes(S.ownTeamId)).length:'Zentrale SG-Playlist wird geladen / ist nicht verfügbar.';
}
function sponsorStatus(text){try{if(window.opener)window.opener.postMessage(envelope({hbSponsorStatus:text}),location.origin);}catch(e){}}
function sponsorAdvance(){if(!sponsorFiles.length)return;sponsorIndex=(sponsorIndex+1)%sponsorFiles.length;sponsorShow();}
function sponsorQueue(force=false){
  if(!isD)return;
  const central=slidesForTeam(standardSlides,teamSlides,S.ownTeamId), signature=JSON.stringify(central.map(x=>[x.src,x.seconds]));
  if(force||signature!==sponsorSignature){
    sponsorSignature=signature;sponsorFiles=central;sponsorIndex=0;sponsorShow();
  }
}
async function loadStandardSponsors(){
  if(standardLoad)return standardLoad;
  standardLoad=(async()=>{
    try{
      const response=await fetch(new URL('./assets/sponsors/playlist.json',location.href),{cache:'no-cache',signal:AbortSignal.timeout(6000)});
      if(!response.ok)throw Error('Standardplaylist nicht erreichbar');
      const manifest=validateSponsorPlaylist(await response.json());
      standardSlides=manifest.slides.map((slide,i)=>({...slide,name:'SG-Sponsor '+(i+1),type:'image/webp'}));
      teamSlides=(manifest.teamSponsors??[]).map(slide=>({...slide,name:slide.sponsorId,type:'image/webp'}));
      if(isD)sponsorQueue(true);else sponsorList();
    }catch(e){if(isD)sponsorStatus(e.message);else{$('sponsor-status').textContent=e.message;sponsorList();}}
  })();return standardLoad;
}
async function sponsorShow(){
  const version=++sponsorVersion;
  clearTimeout(sponsorTimer);sponsorTimer=null;
  const empty=$('sponsor-empty');empty.textContent='Sponsorenfläche – keine Medien verfügbar';empty.style.display=sponsorFiles.length?'none':'';
  if(!sponsorFiles.length){sponsorImages.clear();return;}
  const f=sponsorFiles[sponsorIndex];
  const schedule=(delay=sponsorSlideDelay(f))=>{if(version===sponsorVersion){clearTimeout(sponsorTimer);sponsorTimer=setTimeout(sponsorAdvance,delay);}};
  const fail=e=>{if(version!==sponsorVersion)return;if(!sponsorImages.hasImage()){empty.style.display='';empty.textContent='Medium kann nicht angezeigt werden';}sponsorStatus('Fehler bei '+f.name+': '+(e?.message||'Format oder Codec nicht unterstützt'));schedule(2000);};
  try{
    await sponsorImages.show(f,location.href);
    if(version===sponsorVersion){empty.style.display='none';sponsorStatus('');schedule();}
  }catch(e){fail(e);}
}
addEventListener('message',e=>{
  const d=e.data;if(e.origin!==location.origin||!accept(d))return;
  if(!isD&&e.source===dw&&typeof d.hbSponsorStatus==='string')$('sponsor-status').textContent=d.hbSponsorStatus;
});

function load() {
  const d = JSON.parse(JSON.stringify(D0));
  try {
    const x = JSON.parse(localStorage.getItem(KEY));
    if (x && x.h && x.g) {
      Object.assign(d, x);
      if (typeof d.kbd === 'undefined') d.kbd = 1;
      if (!isD) { d.run = false; d.to=null; d.pz=null; }
      for (const k of ['h', 'g']) d.pen[k] = (d.pen[k] || []).filter(q => typeof q.end === 'number');
    }
  } catch (e) {}
  delete d.sponsor; // Retire old locally saved sponsor preferences.
  if (!isD) d.ts = Date.now();
  return d;
}
function loadLogos() { for (const s of ['h', 'g']) { try { S[s].l = localStorage.getItem(LK + s) || ''; } catch (e) {} } }
function saveLogos() { if(isD||!release)return; try { localStorage.setItem(LK + 'h', S.h.l || ''); localStorage.setItem(LK + 'g', S.g.l || ''); } catch (e) {gate.textContent='Warnung: Logo konnte nicht lokal gespeichert werden.';} }
function dlogos() { for (const s of ['h', 'g']) { try { DL[s] = localStorage.getItem(LK + s) || ''; } catch (e) { DL[s] = ''; } } dlv = S.lv; }
const strip = () => JSON.parse(JSON.stringify(S, (k, v) => k === 'l' ? undefined : v));

/* SYNCHRONISIERUNG ZWISCHEN BEDIENPULT UND ANZEIGETAFEL */
function persist(bcast) {
  if(isD || !release)return;
  try { localStorage.setItem(KEY, JSON.stringify(strip())); } catch (e) { gate.textContent='Warnung: Spielzustand konnte nicht gespeichert werden.'; }
  if (bcast) {
    let m;
    try {
      m = strip();
      if (S.lv !== sentLv) { m.L = { h: S.h.l || '', g: S.g.l || '' }; sentLv = S.lv; }
    } catch (e) { return; }
    if (bc) { try { bc.postMessage(envelope({hb:m})); } catch (e) {} }
    try { if (dw && !dw.closed) dw.postMessage(envelope({hb:m}), location.origin); } catch (e) {}
  }
}
function save() { persist(1); render(); }

function applyS(x) {
  if (!x || !x.h || !x.g) return;
  if (typeof x.ts === 'number' && S.ts && x.ts < S.ts - 50) return;
  lastRx = Date.now();
  if (x.L) { DL = x.L; dlv = x.lv; }
  if(S.gameKey!==x.gameKey||x.to||x.ph===1||x.ph===4)goalAnimation?.stop();
  S = x;
  delete S.sponsor;
  sponsorQueue();
  if (S.lv !== dlv) dlogos();
  render();
}

function askS() {
  lastReq = Date.now();
  try { bc && bc.postMessage(envelope({req:1})); } catch (e) {}
  try { window.opener && window.opener.postMessage(envelope({hbreq:1}), location.origin); } catch (e) {}
}

if (bc) bc.onmessage = e => {
  const d = e.data;
  if (!accept(d)) return;
  if (isD) {
    if (d.hb) applyS(d.hb);
    else if(d.goalEvent)playGoal(d.goalEvent);
  } else if (d.req) {
    sentLv = -1;
    persist(1);
  }
};
addEventListener('message', e => {
  const d = e.data;
  if (e.origin!==location.origin || !accept(d)) return;
  if (isD) {
    if (e.source===window.opener && d.hb) applyS(d.hb);
    else if(e.source===window.opener&&d.goalEvent)playGoal(d.goalEvent);
  } else if (d.hbreq && e.source===dw) {
    sentLv = -1;
    persist(1);
  }
});
addEventListener('storage', e => {
  if (isD && e.key === KEY && e.newValue) {
    try { applyS(JSON.parse(e.newValue)); } catch (x) {}
  }
});

function lg(x) {
  const s = Math.floor(S.t / 1000);
  S.log.push({ t: p2(Math.floor(s / 60)) + ':' + p2(s % 60), x });
}

/* SATTERES HALLENHORN */
function playHorn(baseFreq, dur, isWarn) {
  try {
    const a = ac || (ac = new (window.AudioContext || window.webkitAudioContext)());
    if (a.state === 'suspended') a.resume();
    const now = a.currentTime;

    const master = a.createGain();
    const filter = a.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(isWarn ? 1150 : 1450, now);
    filter.Q.setValueAtTime(2.2, now);

    const comp = a.createDynamicsCompressor();
    comp.threshold.setValueAtTime(-14, now);
    comp.knee.setValueAtTime(12, now);
    comp.ratio.setValueAtTime(4, now);
    comp.attack.setValueAtTime(0.01, now);
    comp.release.setValueAtTime(0.15, now);

    filter.connect(comp);
    comp.connect(master);
    master.connect(a.destination);

    master.gain.setValueAtTime(0.001, now);
    master.gain.linearRampToValueAtTime(0.85, now + 0.035);
    master.gain.setValueAtTime(0.80, now + Math.max(0.05, dur - 0.08));
    master.gain.exponentialRampToValueAtTime(0.001, now + dur + 0.06);

    const f0 = baseFreq || 155;
    const voices = [
      { freq: f0, type: 'sawtooth', gain: 0.45 },
      { freq: f0 * 1.498, type: 'sawtooth', gain: 0.35 },
      { freq: f0 * 2.004, type: 'square', gain: 0.22 },
      { freq: f0 * 0.5, type: 'triangle', gain: 0.40 }
    ];

    voices.forEach(v => {
      const osc = a.createOscillator();
      const vg = a.createGain();
      osc.type = v.type;
      osc.frequency.setValueAtTime(v.freq * 0.96, now);
      osc.frequency.exponentialRampToValueAtTime(v.freq, now + 0.06);
      vg.gain.setValueAtTime(v.gain, now);
      osc.connect(vg);
      vg.connect(filter);
      osc.start(now);
      osc.stop(now + dur + 0.08);
    });
  } catch (e) {}
}

function beep(f, d, warn) {
  if (S.snd.c) playHorn(f, d, warn);
  S.bp = { n: (S.bp ? S.bp.n : 0) + 1, f, d, w: warn ? 1 : 0 };
}
function snd2() { S.snd = { c: $('sc').checked ? 1 : 0, d: $('sd').checked ? 1 : 0 }; save(); }
function test() { beep(155, 1.1, false); save(); }
function toggleKbd() { S.kbd = $('kbd-en').checked ? 1 : 0; save(); }
function hnt(t) { $('hint').textContent = t; clearTimeout(window._ht); window._ht = setTimeout(() => { $('hint').textContent = ''; }, 4000); }

const lim = () => { const h = S.half * 60000; return S.ph <= 1 ? h : S.ph === 2 ? 2 * h : 2 * h + 300000; };
const base = () => { const h = S.half * 60000; return S.ph === 0 ? 0 : S.ph <= 2 ? h : 2 * h; };

function endT() {
  S.run = false;
  lg('Ende der Zeit');
  if (S.ph === 0) {
    S.ph = 1;
    S.pz = { ms: (S.pm || 10) * 60000 };
    lg('Halbzeitpause');
    const pd = $('phase-details');
    if (pd) pd.open = true;
  } else if (S.ph === 2 || S.ph === 3) {
    S.ph = 4;
    lg('Spielende');
  }
  beep(155, 1.6, false);
}

/* ZEITBERECHNUNG AUF BASIS DER ECHTZEIT-STEMPEL (ts) */
function advance() {
  const n = Date.now(), dt = Math.max(0, n - S.ts);
  S.ts = n;
  let ch = false;
  if (S.run) {
    S.t += dt;
    for (const s of ['h', 'g']) S.pen[s] = S.pen[s].filter(x => x.end > S.t);
    if (S.t >= lim()) { S.t = lim(); endT(); ch = true; }
  }
  if (S.to) {
    S.to.ms -= dt;
    if (S.to.b < 1 && S.to.ms <= 10000) { S.to.b = 1; beep(185, 0.38, true); ch = true; }
    if (S.to.b < 2 && S.to.ms <= 0) { S.to.b = 2; beep(155, 1.5, false); ch = true; }
    if (S.to.ms <= -3000) { S.to = null; ch = true; }
  }
  if (S.pz) {
    S.pz.ms -= dt;
    if (S.pz.ms <= 0) {
      S.pz = null; S.ph = 2; S.run = false; S.t = S.half * 60000;
      lg('Beginn 2. Halbzeit');
      beep(155, 1.5, false);
      ch = true;
    }
  }
  return ch;
}
function A() { if (advance()) save(); }

function go(r) {
  A();
  if (S.run === !!r) return;
  if (r) {
    if (S.to) { hnt('Time-out läuft – erst „Time-out beenden“'); return; }
    if (S.ph === 1) { hnt('Halbzeitpause läuft – erst „Pause abbrechen“ oder „2. Halbzeit“'); return; }
    if (S.ph === 4) { hnt('Spielende – für Verlängerung unter Spielphase wählen'); return; }
    if (S.t >= lim()) { hnt('Spielzeit ist bereits abgelaufen'); return; }
  }
  S.run = !!r;
  S.ts = Date.now();
  lg(r ? 'Uhr gestartet' : 'Uhr pausiert');
  save();
}

function openClockSettings(){ $('ti').value=fmt(view().t,0); $('clock-settings-dialog').showModal(); $('ti').focus(); $('ti').select(); }

function setT() {
  A();
  const i = $('ti'), v = i.value.trim();
  let m = /^(\d{1,3})\s*[:.,;\s]\s*(\d{1,2})$/.exec(v);
  if (!m) {
    const d = /^(\d{3,5})$/.exec(v);
    if (d) m = [0, v.slice(0, -2), v.slice(-2)];
    const k = /^(\d{1,2})$/.exec(v);
    if (k) m = [0, k[1], '0'];
  }
  if (!m) { i.style.borderColor = '#ff3333'; i.value = ''; i.placeholder = 'z.B. 29:58'; return; }
  i.style.borderColor = '';
  const sec = Math.min(59, +m[2]);
  S.t = Math.min(lim(), (+m[1] * 60 + sec) * 1000);
  S.ts = Date.now();
  lg('Zeitkorrektur ' + p2(+m[1]) + ':' + p2(sec));
  i.value = '';
  i.placeholder = 'z.B. 18:34';
  save();
}

function setH() {
  A();
  S.half = Math.max(1, Math.min(60, +$('hl').value || 30));
  $('hl').value = S.half;
  if (!S.run && S.ph !== 4) shiftT(base());
  save();
}
function shiftT(nt) {
  const dl = nt - S.t;
  S.t = nt;
  if (dl) for (const s of ['h', 'g']) S.pen[s] = S.pen[s].map(x => ({ end: x.end + dl, nr: x.nr }));
}
function setPh(i) {
  A();
  if (i === S.ph) return;
  S.run = false;
  S.pz = i === 1 ? { ms: (S.pm || 10) * 60000 } : null;
  const h = S.half * 60000;
  let nt = S.t;
  if (i === 0) nt = 0;
  if (i === 1 || i === 2) nt = h;
  if (i === 3) nt = h * 2;
  shiftT(nt);
  S.ph = i;
  S.ts = Date.now();
  lg(PH[i]);
  save();
}
function gl(s, d) {
  const n = S[s].g + d;
  if (n < 0) return;
  A();
  S[s].g = n;
  lg((s === 'h' ? S.h.n : S.g.n) + (d > 0 ? ' Tor (' + S.h.g + ':' + S.g.g + ')' : ' Tor korrigiert (−1)'));
  save();
  if(isHomeGoal(s,d,S.ownSide)&&!S.to&&S.ph!==1&&S.ph!==4)chooseGoal();
  else if(d<0&&pendingGoal){pendingGoal=null;$('scorer-panel').close();}
}
function nm(s, v) { S[s].n = v; save(); }
const logoRevision={h:0,g:0};
function nolg(s) { logoRevision[s]++; S[s].l = ''; S[s].hidden=true; S.lv++; saveLogos(); save(); }
function resetTeam(s){ logoRevision[s]++; S[s].n=S[s].autoName || (s==='h'?'Heim':'Gast'); S[s].l=S[s].autoLogo||''; S[s].hidden=false; $('n'+s).value=S[s].n; S.lv++; saveLogos(); save(); }
async function checkedLogo(value){
  const url=httpsLogoUrl(value);
  // Try a bounded, credential-free fetch and rasterize to a local PNG when CORS permits.
  try {
    const res=await fetch(url,{mode:'cors',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(6000)});
    if(!res.ok || !/^image\/(png|jpeg|webp|svg\+xml|gif)(;|$)/i.test(res.headers.get('content-type')||''))throw Error('Kein Bild');
    const blob=await res.blob(); if(blob.size>8*1024*1024)throw Error('Bild zu groß');
    const temp=URL.createObjectURL(blob);
    try {const im=await loadLogoImage(temp); const c=document.createElement('canvas'),k=Math.min(1,400/Math.max(im.naturalWidth,im.naturalHeight)); c.width=Math.max(1,Math.round(im.naturalWidth*k));c.height=Math.max(1,Math.round(im.naturalHeight*k)); c.getContext('2d').drawImage(im,0,0,c.width,c.height);return c.toDataURL('image/png');} finally {URL.revokeObjectURL(temp);}
  } catch(e) { await loadLogoImage(url); return url; }
}
function loadLogoImage(url){return new Promise((resolve,reject)=>{const im=new Image(); im.referrerPolicy='no-referrer';const timeout=setTimeout(()=>reject(Error('Logo konnte nicht geladen werden')),6000);im.onload=()=>{clearTimeout(timeout);resolve(im);};im.onerror=()=>{clearTimeout(timeout);reject(Error('Logo konnte nicht geladen werden'));};im.src=url;});}
async function logoUrl(s){ const target=S, revision=++logoRevision[s], status=$('logo-status-'+s);status.textContent='Logo wird geprüft …';try{const u=await checkedLogo($('url-'+s).value);if(S!==target||revision!==logoRevision[s])return; S[s].l=u; S[s].hidden=false;S.lv++;saveLogos();save();status.textContent=u.startsWith('https:')?'Externes Logo – offline nicht garantiert.':'Logo lokal gespeichert.';}catch(e){if(S===target&&revision===logoRevision[s])status.textContent=e.message;} }

function processLogoFile(file, cb) {
  if (!file || file.size>8*1024*1024 || !/^image\/(png|jpeg|webp|svg\+xml)$/.test(file.type)) { cb(null); return; }
  const r = new FileReader();
  r.onload = () => {
    
    const im = new Image();
    im.onload = () => {
      const k = Math.min(1, 400 / Math.max(im.width, im.height)), c = document.createElement('canvas');
      try { c.width = Math.max(1,Math.round(im.width * k)); c.height = Math.max(1,Math.round(im.height * k));
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      cb(c.toDataURL('image/png')); } catch(e) { cb(null); }
    };
    im.onerror=()=>cb(null); im.src = r.result;
  }; r.onerror=()=>cb(null);
  r.readAsDataURL(file);
}

function logo(s, inp) {
  const f = inp.files[0], target=S;
  if (!f) return;
  const revision=++logoRevision[s];
  processLogoFile(f, dataUrl => {
    if (dataUrl && S===target && revision===logoRevision[s]) {
      S[s].hidden=false;
      S[s].l = dataUrl;
      S.lv++;
      saveLogos();
      save();
    }
  });
  inp.value = '';
}
function tout(s) {
  A();
  const nn = s === 'h' ? S.h.n : S.g.n;
  if (S.to) { hnt('Es läuft bereits ein Time-out'); return; }
  if (S.tc[s] >= 3) { hnt(nn + ' hat bereits 3 Time-outs genommen'); return; }
  if (S.run) { S.run = false; lg('Uhr pausiert (Time-out)'); }
  S.to = { s, ms: 60000, b: 0 };
  S.tc[s]++;
  S.ts = Date.now();
  lg('Timeout ' + nn);
  beep(155, 0.7, false);
  save();
}
function toEnd() { S.to = null; S.ts = Date.now(); save(); }
let operatorAction=null;
function closeOperatorAction(){operatorAction=null;$('operator-dialog').close();}
function openOperatorAction(type,side=null){
 if(pendingGoal)sendGoal();
 closeOperatorAction();
 operatorAction={type,game:S.gameKey,side:null};
 $('operator-title').textContent=({goal:'Tor hinzufügen',minus:'Tor abziehen',timeout:'Auszeit',penalty:'2-Minuten-Strafe'})[type];
 $('operator-h').textContent=S.h.n||'Heim';$('operator-g').textContent=S.g.n||'Gast';
 $('operator-teams').hidden=false;$('operator-players').hidden=true;$('penalty-number').value='';
 $('operator-dialog').showModal();
 if(side)selectOperatorTeam(side);
}
function selectOperatorTeam(side){
 if(!operatorAction||operatorAction.game!==S.gameKey){closeOperatorAction();return;}
 const type=operatorAction.type;
 if(type!=='penalty'){closeOperatorAction();if(type==='goal')gl(side,1);else if(type==='minus')gl(side,-1);else if(type==='timeout')tout(side);return;}
 operatorAction.side=side;$('operator-teams').hidden=true;$('operator-players').hidden=false;
 $('operator-title').textContent='2-Minuten-Strafe · '+S[side].n;
 const list=$('penalty-list');list.replaceChildren();
 if(S.ownSide===(side==='h'?'home':'away'))for(const player of roster){
  if(player.number===null)continue;
  const b=document.createElement('button');b.type='button';b.textContent='#'+player.number+' · '+player.name;b.onclick=()=>confirmOperatorPenalty(player.number);list.append(b);
 }
 $('penalty-number').focus();
}
function confirmOperatorPenalty(number=$('penalty-number').value){
 if(!operatorAction||operatorAction.type!=='penalty'||!operatorAction.side||operatorAction.game!==S.gameKey){closeOperatorAction();return;}
 const n=String(number).trim();if(n&&!/^\d{1,3}$/.test(n)){ $('penalty-number').reportValidity();return;}
 const side=operatorAction.side;closeOperatorAction();A();
 S.pen[side].push({end:Math.floor(S.t/1000)*1000+120000,nr:n});
 lg(S[side].n+' 2-Minuten-Strafe'+(n?' (Nr. '+n+')':''));
 save();
}
function pen(s){openOperatorAction('penalty',s);}
function dpen(s, i) { S.pen[s].splice(i, 1); save(); }

/* NEUES SPIEL MODAL (HEIM & GAST DIREKT EINRICHTEN) */
function openNewGameModal() {
  if(newGamePending)return;
  modalRevision++;
  selectedFixture=null;
  $('fixture-date').value=berlinToday(); $('fixture-half').value=S.half; $('fixture-home-only').checked=true; $('fixture-venue').value='all'; $('fixture-select').value=''; $('fixture-detail').textContent='';
  populateVenues();populateFixtures();
  refreshFixtures(modalRevision);
  $('m-nh').value = '';
  $('m-ng').value = '';
  for(const side of ['h','g'])resetModalLogo(side);
  $('ng-modal').classList.add('open');
  setTimeout(() => {if($('ng-modal').classList.contains('open'))$('fixture-select').focus();}, 50);
}
function closeNewGameModal() {
  modalRevision++;
  $('ng-modal').classList.remove('open');
  for(const side of ['h','g'])modalLogos[side].revision++;
}
let newGamePending=false, modalRevision=0;
let fixtureSnapshot=null, fixtureManifest=null, selectedFixture=null;
const modalLogos={h:{revision:0,asset:'',verified:'',status:'missing',override:false},g:{revision:0,asset:'',verified:'',status:'missing',override:false}};
function clearModalLogoInputs(side){
  $('m-url-'+side).value='';$('m-l'+side).value='';$('m-clr-l'+side).checked=false;
}
function renderModalLogo(side){
  const state=modalLogos[side],ready=state.status==='ready',checking=state.status==='checking';
  const preview=$('m-preview-'+side),status=$('m-logo-status-'+side),edit=$('m-logo-edit-'+side);
  status.dataset.status=state.status;
  status.textContent=checking?'Vereinslogo wird geprüft …':ready?'Vereinslogo vorhanden – wird automatisch übernommen':state.asset?'Vereinslogo konnte nicht geladen werden – optional manuell ergänzen':'Kein Vereinslogo zugeordnet – optional manuell ergänzen';
  if(ready){preview.src=state.verified;preview.hidden=false;}else{preview.hidden=true;preview.removeAttribute('src');}
  edit.hidden=!ready;edit.textContent=state.override?'Automatisches Logo verwenden':'Logo ändern';
  edit.setAttribute('aria-expanded',String(ready&&state.override));
  $('m-logo-fields-'+side).hidden=checking||(ready&&!state.override);
  $('confirm-new-game').disabled=newGamePending||Object.values(modalLogos).some(s=>s.status==='checking');
}
function resetModalLogo(side){
  const state=modalLogos[side];
  Object.assign(state,{revision:state.revision+1,asset:'',verified:'',status:'missing',override:false});
  clearModalLogoInputs(side);renderModalLogo(side);
}
async function checkModalLogo(side,{reset=false,retry=false}={}){
  const state=modalLogos[side],asset=fixtureLogo(selectedFixture,side==='h'?'home':'away');
  if(reset)resetModalLogo(side);
  if(!reset&&state.asset===asset&&!(retry&&state.status==='missing'&&asset))return;
  const revision=++state.revision, modal=modalRevision;
  Object.assign(state,{asset,verified:'',status:asset?'checking':'missing'});
  renderModalLogo(side);
  if(!asset)return;
  try{
    const img=await loadLogoImage(asset);
    if(!img.naturalWidth||!img.naturalHeight)throw Error('Leere Logodatei');
    if(state.revision!==revision||modalRevision!==modal)return;
    state.verified=asset;state.status='ready';
  }catch{
    if(state.revision!==revision||modalRevision!==modal)return;
    state.status='missing';
  }
  renderModalLogo(side);
}
function toggleModalLogo(side){
  const state=modalLogos[side];if(state.status!=='ready'||newGamePending)return;
  state.override=!state.override;
  if(!state.override)clearModalLogoInputs(side);
  renderModalLogo(side);
}
async function refreshFixtures(revision=modalRevision){
  const status=$('fixture-status'); status.textContent='Spielplan wird geladen …';
  const [fixtures,logos]=await Promise.allSettled([
    fetchFixtureSnapshot(new URL('./data/scoreboard-fixtures.json',location.href)),
    fetch(new URL('./data/club-logos.json',location.href),{cache:'no-cache',signal:AbortSignal.timeout(6000)}).then(r=>{if(!r.ok)throw Error('Keine Logo-Daten');return r.json();})
  ]);
  if(revision!==modalRevision)return;
  fixtureManifest=logos.status==='fulfilled'?logos.value:fixtureManifest;
  if(fixtures.status==='fulfilled'){
    fixtureSnapshot=fixtures.value.data;
    const date=new Date(fixtureSnapshot.generatedAt);
    status.textContent=(fixtures.value.cached?'Gespeicherter Datenstand (offline/veraltet): ':'Datenstand: ')+date.toLocaleString('de-DE',{timeZone:'Europe/Berlin'})+(fixtureManifest?'':' · Logo-Daten fehlen');
    populateVenues(); populateFixtures();
    if(selectedFixture)for(const side of ['h','g'])void checkModalLogo(side,{retry:true});
  }else{
    status.textContent='Kein Spielplan verfügbar. Manuelle Spielanlage möglich.';
    if(fixtureSnapshot){populateVenues();populateFixtures();}
  }
}
function populateVenues(){
  const el=$('fixture-venue'),old=el.value;
  el.replaceChildren(new Option('Alle Hallen','all'));
  const venues=venuesFor(fixtureSnapshot||{matches:[]},{date:$('fixture-date').value,homeOnly:$('fixture-home-only').checked});
  for(const [key,name] of venues)el.add(new Option(name,key));
  el.value=venues.some(([key])=>key===old)?old:'all';
}
function populateFixtures(){
  const select=$('fixture-select'),old=selectedFixture?.matchId||'';
  select.replaceChildren(new Option('Manuelles Spiel',''));
  for(const m of pickerFixtures(fixtureSnapshot,{date:$('fixture-date').value,venue:$('fixture-venue').value,homeOnly:$('fixture-home-only').checked})){
    const blocked=!pickerCanSelect(m), option=new Option((m===TEST_FIXTURE?'TEST · 22.11.2026 · ':'')+(m.localTime||'Zeit offen')+' · '+fixtureLabel(m,'home')+' – '+fixtureLabel(m,'away')+(blocked?' (nicht auswählbar)':''),m.matchId);
    option.disabled=blocked;select.add(option);
  }
  if(old&&[...select.options].some(o=>o.value===old&&!o.disabled)){
    select.value=old;
    selectedFixture=pickerMatch(fixtureSnapshot,old);
  }else if(old)chooseFixture();
}
function chooseFixture(){
  const id=$('fixture-select').value;
  selectedFixture=pickerMatch(fixtureSnapshot,id);
  const m=selectedFixture;
  for(const side of ['h','g']){
    const teamSide=side==='h'?'home':'away';
    $('m-n'+side).value=m?displayName(m,teamSide):'';
    void checkModalLogo(side,{reset:true});
  }
  $('fixture-half').value=m?.rules?.halfMinutes||S.half;
  $('fixture-detail').textContent=m?[
    m===TEST_FIXTURE?'Historisches Testspiel · 22.11.2026 · kein offizieller Spielbetrieb':'',m.venue?.name||'Halle unbekannt',m.competition||'Wettbewerb unbekannt',
    m.rules?'2 × '+m.rules.halfMinutes+' Min.':'Spielzeit manuell prüfen',
    m.status.cancelled===null||m.status.postponed===null?'Absage-/Verlegungsstatus nicht verfügbar: Ansetzung vor Ort bestätigen.':''
  ].filter(Boolean).join(' · '):'';
}
function fixtureLogo(m,side){
  return m?clubLogo(fixtureManifest,m[side]?.clubId):'';
}
if(!isD){
  $('fixture-refresh').addEventListener('click',()=>refreshFixtures());
  $('fixture-date').addEventListener('change',()=>{populateVenues();populateFixtures();});
  $('fixture-venue').addEventListener('change',populateFixtures);
  $('fixture-home-only').addEventListener('change',()=>{populateVenues();populateFixtures();});
  $('fixture-select').addEventListener('change',chooseFixture);
  for(const side of ['h','g'])$('m-logo-edit-'+side).addEventListener('click',()=>toggleModalLogo(side));
}

async function confirmNewGame() {
  if(newGamePending||Object.values(modalLogos).some(s=>s.status==='checking'))return;
  if (S.run || S.t || S.h.g || S.g.g || S.to || S.pz) { if(!confirm('Aktuelles Spiel wirklich zurücksetzen?'))return; }
  const before=S, revision=modalRevision, match=selectedFixture;
  const half=Number($('fixture-half').value);
  if(!Number.isInteger(half)||half<1||half>60){alert('Bitte eine gültige Halbzeitdauer angeben.');return;}
  if(match&&(match.status.cancelled===null||match.status.postponed===null)&&!confirm('Absage-/Verlegungsstatus ist nicht verfügbar. Findet das Spiel wie ausgewählt statt?'))return;
  const inputs=['h','g'].map(side=>{
    const teamSide=side==='h'?'home':'away';
    const name=$('m-n'+side).value.trim()||(side==='h'?'Heim':'Gast');
    return {side,name,autoName:match?displayName(match,teamSide):name,autoLogo:modalLogos[side].verified,hidden:!$('m-logo-fields-'+side).hidden&&$('m-clr-l'+side).checked,file:$('m-logo-fields-'+side).hidden?null:$('m-l'+side).files[0],url:$('m-logo-fields-'+side).hidden?'':$('m-url-'+side).value.trim()};
  });
  newGamePending=true;
  const buttons=$('ng-modal').querySelectorAll('button,input,select');
  buttons.forEach(el=>el.disabled=true);
  try{
    const logos=await Promise.all(inputs.map(async input=>{
      if(input.hidden)return '';
      if(input.file){const data=await new Promise(resolve=>processLogoFile(input.file,resolve));if(!data)throw Error('Logo-Datei konnte nicht gelesen werden: '+input.name);return data;}
      return input.url?checkedLogo(input.url):input.autoLogo;
    }));
    if(S!==before || revision!==modalRevision)return;
    const {snd,kbd,bp,pm,lv}=S;
    S=JSON.parse(JSON.stringify(D0));
    Object.assign(S,{half,snd,kbd,bp,pm,lv:lv+1,ts:Date.now(),t:0,hasGame:true});
    S.gameKey=crypto.randomUUID();S.ownSide=match?.ownSide??null;S.ownTeamId=ownTeamId(match);
    S.matchId=match?.matchId||null; S.fixture=match?{matchId:match.matchId,localDate:match.localDate,localTime:match.localTime,venue:match.venue,rules:match.rules}:null;
    $('hl').value=half;
    inputs.forEach((input,i)=>{const team=S[input.side];team.n=input.name;team.autoName=input.autoName;team.autoLogo=input.autoLogo;team.l=logos[i];team.hidden=input.hidden;logoRevision[input.side]++;$('n'+input.side).value=team.n;$('logo-status-'+input.side).textContent=logos[i].startsWith('https:')?'Externes Logo – offline nicht garantiert.':'';});
    $('phase-details').open=false;
    saveLogos();save();sponsorList();closeNewGameModal();void loadTeamRoster();
    hnt('Neues Spiel gestartet: '+S.h.n+' vs. '+S.g.n);
  }catch(e){alert(e.message);}
  finally{newGamePending=false;buttons.forEach(el=>el.disabled=false);$('confirm-new-game').disabled=Object.values(modalLogos).some(s=>s.status==='checking');}
}

function csv() {
  const t = 'Spielzeit;Ereignis\n' + S.log.map(e => e.t + ';' + e.x).join('\n');
  const a = $('cs');
  a.style.display = 'block';
  a.value = t;
  a.select();
  try { navigator.clipboard.writeText(t); hnt('Protokoll als CSV in Zwischenablage kopiert'); } catch (e) {}
}
function setPm() { S.pm = Math.max(1, Math.min(30, +$('pm').value || 10)); save(); }
function pzEnd() {
  A();
  if (!S.pz) return;
  S.pz = null; S.ph = 2; S.run = false; S.t = S.half * 60000; S.ts = Date.now();
  lg('Pause abgebrochen, Beginn 2. Halbzeit');
  save();
}

/* EXAKTE ECHTZEIT-INTERPOLATION AUF BEDIENPULT UND ANZEIGETAFEL */
function view() {
  const dt = S.ts ? Math.max(0, Date.now() - S.ts) : 0,
    t = S.run ? Math.min(S.t + dt, lim()) : S.t,
    P = a => {
      const r = a.map(x => ({ ms: x.end - t, nr: x.nr }));
      return isD ? r.filter(x => x.ms > 0) : r;
    };
  return {
    t,
    pen: { h: P(S.pen.h), g: P(S.pen.g) },
    to: S.to && S.to.ms - dt > -3000 ? { s: S.to.s, ms: S.to.ms - dt } : null,
    pz: S.pz ? { ms: Math.max(0, S.pz.ms - dt) } : null
  };
}

function tick() {
  if (advance()) { save(); return; }
  render();
  if (Date.now() - lastP > 500) { lastP = Date.now(); persist(1); }
}

function pens(a, id, ed) {
  const k = a.map(x => fmt(x.ms, 1) + x.nr).join('|') + ed + id;
  if (window['_' + id] === k) return;
  window['_' + id] = k;
  $(id).innerHTML = a.map((x, i) => '<span>' + (x.nr ? (ed ? '#' + esc(x.nr) + ' ' : '<i>#' + esc(x.nr) + '</i>') : '') + fmt(x.ms, 1) + (ed ? '<button onclick="dpen(\'' + ed + '\',' + i + ')">✕</button>' : '') + '</span>').join('');
}

function enterDisplayFullscreen() {
  const e = document.documentElement;
  const req = e.requestFullscreen || e.webkitRequestFullscreen || e.msRequestFullscreen;
  if (req) req.call(e).then(() => {
    const p = $('fs-prompt');
    if (p) p.classList.remove('show');
  }).catch(() => {});
}

function render() {
  const v = view();
  if (S.run || S.to || S.pz) {
    clearTimeout(window._rt);
    window._rt = setTimeout(render, Math.max(20, 1000 - (v.t % 1000) + 1));
  }
  if (isD) {
    $('D').dataset.mode=displayModeFor(S,sponsorFiles.length>0);
    if (S.bp && S.bp.n > lb) {
      if (S.snd.d) playHorn(S.bp.f, S.bp.d, !!S.bp.w);
      lb = S.bp.n;
    }
    $('dph').textContent = PH[S.ph];
    $('dnh').textContent = S.h.n;
    $('dng').textContent = S.g.n;
    for (const [i, s] of [['lh', 'h'], ['lgg', 'g']]) {
      const u = S[s].hidden ? '' : DL[s] || BALL;
      const img=$(i); img.style.display=u?'':'none';
      if (u && img.dataset.requestedLogo !== u) { img.dataset.requestedLogo=u; img.onerror=()=>{if(img.getAttribute('src')!==BALL)img.src=BALL;}; img.src=u; }
    }
    $('conn').style.display = Date.now() - lastRx > 4000 ? 'block' : 'none';
    $('dh').textContent = S.h.g;
    $('dg').textContent = S.g.g;
    $('dclk').textContent = v.pz ? fmt(v.pz.ms, 1) : fmt(v.t, 0);
    $('dclk').style.color = v.pz ? 'var(--grn)' : (S.run ? 'var(--grn)' : 'var(--red)');
    pens(v.pen.h.slice(0, 3), 'dpl', '');
    pens(v.pen.g.slice(0, 3), 'dpr', '');
    $('dots-h').textContent = '●'.repeat(S.tc.h);
    $('dots-g').textContent = '●'.repeat(S.tc.g);
    $('phase-short').textContent = ['1. HZ', 'PAUSE', '2. HZ', 'VL', 'ENDE'][S.ph] || '';
    const b = $('tob');
    if (v.to) {
      const h = '<div class="t1">TEAM-TIME-OUT</div><div class="t2">' + esc(v.to.s === 'h' ? S.h.n : S.g.n) + '</div><b>' + Math.max(0, Math.ceil(v.to.ms / 1000)) + '</b>';
      if (b._h !== h) { b.innerHTML = h; b._h = h; }
      b.style.display = 'flex';
    } else {
      b.style.display = 'none';
      b._h = '';
    }
    return;
  }

  for(const s of ['h','g']){
   const img=$('mini-'+s),src=S[s].hidden?'':S[s].l||BALL;
   img.hidden=!src;if(src&&img.getAttribute('src')!==src)img.src=src;
   $('to-dots-'+s).textContent='●'.repeat(S.tc[s])+'○'.repeat(Math.max(0,3-S.tc[s]));
  }
  $('operator-timeout').hidden=!v.to;
  // Farbcodierung laufende vs. pausierte Uhr
  const clkCard = $('clock-card');
  clkCard.classList.toggle('is-running', S.run);
  clkCard.classList.toggle('is-stopped', !S.run);
  $('top-badge').textContent = S.run ? 'Uhr läuft' : 'Pause';
  $('top-badge').style.color = S.run ? 'var(--grn)' : 'var(--red)';
  $('top-badge').style.borderColor = S.run ? 'var(--grn)' : 'var(--red)';

  $('ct').textContent = fmt(v.t, 0);
  $('sig').textContent = 'Signal bei ' + fmt(lim(), 0);
  $('pzs').textContent = v.pz ? 'Pause läuft: ' + fmt(v.pz.ms, 1) + ' – danach automatisch 2. Halbzeit' : '';
  $('pzb').style.display = v.pz ? '' : 'none';
  $('cph').textContent = PH[S.ph] + (S.run ? ' · UHR LÄUFT' : ' · PAUSE');
  $('phase-summary-badge').textContent = v.pz ? 'Pause: ' + fmt(v.pz.ms, 1) : PH[S.ph];

  $('sh').textContent = S.h.g;
  $('sg').textContent = S.g.g;
  pens(v.pen.h, 'ph', 'h');
  pens(v.pen.g, 'pg', 'g');

  $('tos').textContent = v.to
    ? 'Time-out ' + (v.to.s === 'h' ? S.h.n : S.g.n) + ': ' + Math.max(0, Math.ceil(v.to.ms / 1000)) + ' s'
    : 'kein Time-out aktiv (Heim: ' + S.tc.h + ' · Gast: ' + S.tc.g + ')';

  $('kbd-en').checked = !!S.kbd;
  $('shortcut-bar').classList.toggle('disabled', !S.kbd);

  document.querySelectorAll('#phb button').forEach((b, i) => b.classList.toggle('on', i === S.ph));

  const L = S.log.map(e => e.t + '  ' + e.x);
  const k = L.length + '|' + S.h.n + '|' + S.h.g + '|' + S.g.n + '|' + S.g.g;
  if (window._l !== k) {
    window._l = k;
    $('lg').innerHTML = L.slice().reverse().map(x => '<div>' + esc(x) + '</div>').join('');
    $('pr').innerHTML = '<h2>' + esc(S.h.n) + ' ' + S.h.g + ' : ' + S.g.g + ' ' + esc(S.g.n) + '</h2>' + L.map(x => '<div>' + esc(x) + '</div>').join('');
  }
}

/* DIREKTES ÖFFNEN AUF DEM 2. MONITOR / TV IM VOLLBILD */
async function openD() {
  const url = location.href.split('#')[0] + '#anzeige';
  let targetScreen = null;
  let features = 'popup=yes,left=0,top=0,width=1920,height=1080,menubar=no,toolbar=no,location=no,status=no';

  try {
    if (window.getScreenDetails) {
      const sd = await window.getScreenDetails();
      const cur = sd.currentScreen;
      targetScreen =
        sd.screens.find(x => (x.left !== cur.left || x.top !== cur.top) && !x.isPrimary) ||
        sd.screens.find(x => x.left !== cur.left || x.top !== cur.top) ||
        cur;
      if (targetScreen) {
        features = `popup=yes,left=${targetScreen.availLeft},top=${targetScreen.availTop},width=${targetScreen.availWidth},height=${targetScreen.availHeight},menubar=no,toolbar=no,location=no,status=no`;
      }
    } else if (screen.width > window.screen.availWidth) {
      features = `popup=yes,left=${window.screen.availWidth},top=0,width=1920,height=1080,menubar=no,toolbar=no,location=no,status=no`;
    }
  } catch (e) {}

  dw = window.open(url, keys.windowName, features);
  if (!dw) return;

  try { dw.focus(); } catch (e) {}
  persist(1);
  setTimeout(() => persist(1), 250);
  setTimeout(() => persist(1), 700);

  if (targetScreen) {
    try {
      dw.moveTo(targetScreen.availLeft, targetScreen.availTop);
      dw.resizeTo(targetScreen.availWidth, targetScreen.availHeight);
    } catch (e) {}
  }

  // Versucht Vollbild direkt über die Multi-Screen-API oder im geöffneten Fenster
  const tryFs = () => {
    try {
      if (targetScreen && dw.document && dw.document.documentElement.requestFullscreen) {
        dw.document.documentElement.requestFullscreen({ screen: targetScreen }).catch(() => {
          dw.document.documentElement.requestFullscreen().catch(() => {});
        });
      } else if (dw.document && dw.document.documentElement.requestFullscreen) {
        dw.document.documentElement.requestFullscreen().catch(() => {});
      }
    } catch (e) {}
  };
  setTimeout(tryFs, 200);
  setTimeout(tryFs, 650);
}

function fs() {
  const e = document.documentElement;
  (document.fullscreenElement ? document.exitFullscreen() : e.requestFullscreen()).catch(() => {});
}

// Audio nach erster Interaktion freischalten & Button-Fokus lösen
addEventListener('pointerdown', () => { try { (ac || (ac = new (window.AudioContext || window.webkitAudioContext)())).resume(); } catch (e) {} });
addEventListener('click', e => { const b = e.target.closest && e.target.closest('button'); if (b) b.blur(); });
addEventListener('change', e => { const t = e.target; if (t.type === 'checkbox' || t.tagName === 'SELECT') t.blur(); });

if (isD) {
  document.documentElement.classList.add('disp');
  document.title = 'Anzeigetafel';
  // Mauszeiger auf der Anzeigetafel nicht ausblenden.
  document.body.style.cursor = 'auto';
  dlogos();
  sponsorQueue(true);loadStandardSponsors();

  // Direkt beim Laden Vollbild versuchen; falls Browser eine Nutzergeste verlangt, Overlay anzeigen
  setTimeout(() => {
    const req = document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen;
    if (req && !document.fullscreenElement) {
      req.call(document.documentElement).catch(() => {
        const pr = $('fs-prompt');
        if (pr && !document.fullscreenElement) pr.classList.add('show');
      });
    }
  }, 120);

  document.addEventListener('fullscreenchange', () => {
    const pr = $('fs-prompt');
    if (pr) pr.classList.toggle('show', !document.fullscreenElement);
  });

  addEventListener('click', () => {
    if (!document.fullscreenElement) enterDisplayFullscreen();
  });
  addEventListener('keydown', e => { if (e.key === 'f' || e.key === 'F') fs(); });
  askS();
  setInterval(() => { if (Date.now() - lastRx > 3000 && Date.now() - lastReq > 1500) askS(); render(); }, 100);
} else {
  $('C').inert=false;
  void setupOffline(text=>{$('offline-status').textContent=text;});
  const connection=()=>{$('connection-status').textContent=navigator.onLine?'':'Offline · Spielsteuerung bleibt lokal.';};
  addEventListener('online',connection);addEventListener('offline',connection);connection();
  void fetchFixtureSnapshot(new URL('./data/scoreboard-fixtures.json',location.href)).then(({data,cached})=>{$('offline-fixtures').textContent=(cached?'Spielplan lokal (älterer Stand): ':'Spielplan gespeichert: ')+data.generatedAt;},()=>{$('offline-fixtures').textContent='Kein lokaler Spielplan verfügbar; manuelle Spiele möglich.';});
  loadStandardSponsors();
  $('operator-dialog').addEventListener('cancel',e=>{e.preventDefault();closeOperatorAction();});
  $('scorer-panel').addEventListener('cancel',e=>{e.preventDefault();sendGoal();});
  $('penalty-number').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();confirmOperatorPenalty();}});
  $('fetch-match-roster').onclick=fetchMatchRoster;$('scorer-skip').onclick=()=>sendGoal();void loadTeamRoster();
  loadLogos();
  $('phb').innerHTML = PH.map((p, i) => '<button onclick="setPh(' + i + ')">' + p + '</button>').join('');
  $('nh').value = S.h.n;
  $('ng').value = S.g.n;
  $('sc').checked = !!S.snd.c;
  $('pm').value = S.pm || 10;
  $('sd').checked = !!S.snd.d;
  $('hl').value = S.half;
  $('kbd-en').checked = !!S.kbd;

  if (S.ph === 1 || S.pz) $('phase-details').open = true;

  // Tastatur-Shortcuts (nur wenn aktiviert, Modal zu und kein Eingabefeld fokussiert)
  addEventListener('keydown', e => {
    if(e.key==='Escape'&&pendingGoal){sendGoal();return;}
    if (e.key === 'Escape' && $('ng-modal').classList.contains('open')) {
      closeNewGameModal();
      return;
    }
    if (!S.kbd || $('ng-modal').classList.contains('open') || $('operator-dialog').open || $('scorer-panel').open || $('clock-settings-dialog').open) return;
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    const tag = document.activeElement && document.activeElement.tagName;
    if (/INPUT|TEXTAREA|SELECT/.test(tag)) return;

    if(e.repeat){if(e.code==='Space'||['1','2','z','h','g','s'].includes(e.key.toLowerCase()))e.preventDefault();return;}
    if (e.code === 'Space') {
      e.preventDefault();
      go(!S.run);
    } else if (e.key === '1') {
      e.preventDefault();openOperatorAction('goal');
    } else if (e.key === '2') {
      e.preventDefault();openOperatorAction('minus');
    } else if (e.key.toLowerCase() === 'z') {
      e.preventDefault();openOperatorAction('penalty');
    } else if (e.key.toLowerCase() === 'h') {
      e.preventDefault();tout('h');
    } else if (e.key.toLowerCase() === 'g') {
      e.preventDefault();tout('g');
    } else if (e.key.toLowerCase() === 's') {
      e.preventDefault();test();
    }
  });
  addEventListener('keyup', e => {
    if (S.kbd && e.code === 'Space' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) {
      e.preventDefault();
    }
  });

  let tm = 0;
  const fb = () => { if (!tm) tm = setInterval(tick, 100); };
  try {
    const w = new Worker(URL.createObjectURL(new Blob(['setInterval(function(){postMessage(0)},100)'], { type: 'text/javascript' })));
    w.onmessage = tick;
    w.onerror = fb;
  } catch (e) { fb(); }
  save();
  if(shouldOpenNewGame(S))openNewGameModal();
}
render();

if(isD){Object.assign(window,{enterDisplayFullscreen,fs});}else{Object.assign(window,{openClockSettings,openOperatorAction,selectOperatorTeam,closeOperatorAction,confirmOperatorPenalty,openNewGameModal,openD,go,setT,setH,setPm,pzEnd,nm,gl,tout,pen,logo,nolg,logoUrl,resetTeam,toEnd,toggleKbd,snd2,test,csv,closeNewGameModal,confirmNewGame,setPh,dpen,fs});}
