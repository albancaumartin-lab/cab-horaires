const PREFIX='cab-shell-'+encodeURIComponent(new URL(self.registration.scope).pathname)+'-';
const CACHE=PREFIX+'v1.1-lieu';
const FILES=['./','./index.html','./style.css','./core.js','./calendar.js','./reports.js','./store.js','./app.js','./home-forecast.js','./audit-view.js','./rights.js','./excel-file.js','./import-core.js','./v05-ui.js','./places.js','./manifest.webmanifest','./icon.svg','./icon-192.png','./icon-512.png','./tests.html','./browser-tests.js','./preparation.html','./preparation.js'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES))));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith(PREFIX)&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
// Une mise à jour attend la fermeture des anciennes pages : pas de mélange de versions.
self.addEventListener('fetch',e=>{
 const url=new URL(e.request.url),scope=new URL(self.registration.scope);
 if(e.request.method!=='GET'||url.origin!==scope.origin||!url.pathname.startsWith(scope.pathname))return;
 e.respondWith(caches.open(CACHE).then(async cache=>{
  // Les paramètres de lancement Android ne doivent pas empêcher le démarrage hors ligne.
  const key=e.request.mode==='navigate'&&(url.pathname===scope.pathname||url.pathname===scope.pathname+'index.html')?'./index.html':e.request;
  return await cache.match(key)||fetch(e.request);
 }));
});
