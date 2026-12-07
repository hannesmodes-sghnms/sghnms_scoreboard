// Native worker lifecycle: never skip waiting or claim running hall windows.
export async function setupOffline(status){
  if(!('serviceWorker' in navigator)){status('Offline nicht verfügbar (Service Worker fehlt).');return;}
  const sw=navigator.serviceWorker,scope=new URL('../',import.meta.url);
  try{
    let registration=await sw.getRegistration(scope.href);
    if(!registration||registration.scope!==scope.href)registration=await sw.register(new URL('offline-worker.js',scope),{scope:scope.href,updateViaCache:'none'});
    let refreshing=false,again=false,retry=null,attempts=0;
    async function refresh(){
      if(refreshing){again=true;return;}
      refreshing=true;
      try{
        clearTimeout(retry);
        // Read a fresh registration instead of relying on an old wrapper.
        registration=await sw.getRegistration(scope.href)||registration;
        if(registration.waiting){status('Update bereit. Nach allen Spielen alle Anzeigetafel-Fenster schließen und erneut öffnen.');return;}
        const controller=sw.controller;
        if(!controller){status(registration.installing?'Offline-Paket wird vorbereitet …':registration.active?'Offline-Paket installiert. Vor dem Spiel einmal neu laden.':'Offline-Paket noch nicht bereit.');return;}
        const channel=new MessageChannel();
        const result=await new Promise(resolve=>{
          const timeout=setTimeout(()=>{channel.port1.close();resolve(null);},8000);
          channel.port1.onmessage=e=>{clearTimeout(timeout);channel.port1.close();resolve(e.data);};
          try{controller.postMessage({type:'scoreboard-offline-status'},[channel.port2]);}catch{clearTimeout(timeout);channel.port1.close();resolve(null);}
        });
        registration=await sw.getRegistration(scope.href)||registration;
        if(registration.waiting){status('Update bereit. Nach allen Spielen alle Anzeigetafel-Fenster schließen und erneut öffnen.');return;}
        if(controller!==sw.controller){again=true;return;}
        if(result?.ready){
          // A controller can briefly lag behind registration activation. Do not
          // report readiness for a version that no longer owns the registration.
          if(registration.active&&registration.active!==controller){
            status('Versionswechsel: alle Anzeigetafel-Fenster schließen und online erneut öffnen.');return;
          }
          attempts=0;status('Offline-Paket vollständig · '+result.version.slice(0,12));return;
        }
        if(!result&&attempts++<3){status('Offline-Paket wird geprüft …');retry=setTimeout(()=>void refresh(),1000);return;}
        status('Offline-Paket nicht vollständig; vor Spielbeginn online prüfen.');
      }catch(e){status('Offline-Paket nicht vorbereitet: '+e.message);}
      finally{refreshing=false;if(again){again=false;void refresh();}}
    }
    const watch=w=>w?.addEventListener('statechange',()=>void refresh());
    watch(registration.installing);registration.addEventListener('updatefound',()=>{watch(registration.installing);void refresh();});
    sw.addEventListener('controllerchange',()=>void refresh());
    addEventListener('online',()=>{attempts=0;void refresh();});
    addEventListener('offline',()=>{attempts=0;void refresh();});
    document.addEventListener('visibilitychange',()=>{if(!document.hidden){attempts=0;void refresh();}});
    await refresh();
    // Navigation already performs the native update check. Avoid competing startup
    // update() calls in each controller/display; an online reconnect can check again.
    addEventListener('online',()=>{if(!registration.waiting&&!registration.installing)void registration.update().catch(()=>{});});
  }catch(e){status('Offline-Paket nicht vorbereitet: '+e.message);}
}
