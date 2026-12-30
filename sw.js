const CACHE='app-cantiere-v0111-iphone29';
const FILES=['./','./index.html','./styles.css','./app.js','./manifest.webmanifest','./notebook-icon.png','./calendar-icon.png','./helmet-icon.png','./gear-icon.png','./app-icon-180.png','./app-icon-192.png','./app-icon-512.png'];

self.addEventListener('install',event=>{
  event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(FILES.map(file=>new Request(file,{cache:'reload'})))));
  self.skipWaiting();
});

self.addEventListener('activate',event=>{
  // Elimina solo le vecchie cache di questa app.
  event.waitUntil(caches.keys()
    .then(keys=>Promise.all(keys.filter(k=>k.startsWith('app-cantiere-')&&k!==CACHE).map(k=>caches.delete(k))))
    .then(()=>self.clients.claim()));
});

self.addEventListener('fetch',event=>{
  const request=event.request;
  if(request.method!=='GET') return;
  const url=new URL(request.url);
  const scopeUrl=new URL(self.registration.scope);
  // Gestisce esclusivamente richieste same-origin all'interno dello scope dell'app.
  if(url.origin!==scopeUrl.origin || !url.href.startsWith(scopeUrl.href)) return;
  event.respondWith((async()=>{
    const cache=await caches.open(CACHE);
    const cached=await cache.match(request);
    if(cached) return cached;
    try{
      const response=await fetch(request);
      if(response && response.ok && response.type==='basic'){
        await cache.put(request,response.clone());
      }
      return response;
    }catch(error){
      if(request.mode==='navigate'){
        const fallback=await cache.match('./index.html');
        if(fallback) return fallback;
      }
      return new Response('Contenuto non disponibile offline.',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}});
    }
  })());
});

self.addEventListener('push',event=>{
  let m={};try{m=event.data.json();}catch{}
  event.waitUntil(self.registration.showNotification(m.title||'APP CANTIERE',{body:m.body||'',tag:m.tag,icon:'./app-icon-192.png'}));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  event.waitUntil(self.clients.matchAll({type:'window'}).then(list=>list.length?list[0].focus():self.clients.openWindow('./')));
});
