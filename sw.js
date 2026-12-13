// Release-isolated offline worker. QA build injects a verified manifest.
const RELEASE_MANIFEST = null;
const PREFIX='alnoor-release-', COMPLETE='/__alnoor_complete__';
const cacheName=id=>PREFIX+id;
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
const absolute=p=>new URL(p,self.location.origin).href;
async function verifiedResponse(url,expected){
 const r=await fetch(absolute(url),{cache:'no-store',redirect:'error'});
 if(!r.ok||r.redirected||r.type!=='basic')throw Error('Release asset unavailable: '+url);
 if(hex(await crypto.subtle.digest('SHA-256',await r.clone().arrayBuffer()))!==expected)
   throw Error('Release asset mismatch: '+url);
 return r;
}
async function installRelease(m){
 if(!m||!/^[a-f0-9]{64}$/.test(m.id)||!m.assets['/'])throw Error('Missing release manifest');
 const name=cacheName(m.id);
 if((await caches.keys()).includes(name)){
   const c=await caches.open(name);
   if(await c.match(absolute(COMPLETE))){
     for(const [p,h] of Object.entries(m.assets)){
       const r=await c.match(absolute(p));
       if(!r||hex(await crypto.subtle.digest('SHA-256',await r.arrayBuffer()))!==h)
         throw Error('Cached release incomplete: '+p);
     }
     return;
   }
 }
 const c=await caches.open(name);
 try{
   for(const [p,h] of Object.entries(m.assets))await c.put(absolute(p),await verifiedResponse(p,h));
   await c.put(absolute(COMPLETE),new Response(m.id));
 }catch(e){await caches.delete(name);throw e;}
}
self.addEventListener('install',e=>e.waitUntil(installRelease(RELEASE_MANIFEST).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
// Retain verified old release caches for open pages and rollback. Never clear IndexedDB.
const unavailable=()=>new Response('Release asset unavailable. Reopen the app when online.',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}});
async function releaseFetch(req,m){
 const u=new URL(req.url),match=u.pathname.match(/^\/release-assets\/([a-f0-9]{64})\/.+$/);
 let name,p;
 if(match){
   if(u.search)return unavailable();
   name=cacheName(match[1]);p=u.pathname;
 }else if(m&&req.mode==='navigate'&&['/','/index.html'].includes(u.pathname)){
   name=cacheName(m.id);p='/';
 }else if(m&&req.mode==='navigate'&&['/print/','/print/index.html'].includes(u.pathname)){
   name=cacheName(m.id);p='/print/';
 }else if(m&&Object.prototype.hasOwnProperty.call(m.assets,u.pathname)&&!u.search){
   name=cacheName(m.id);p=u.pathname;
 }else{
   // Legacy executable paths are not aliases to new code.
   if(/\.(?:js|css|mjs)$/i.test(u.pathname))return unavailable();
   return fetch(req);
 }
 if(!(await caches.keys()).includes(name))return unavailable();
 const c=await caches.open(name);
 if(!await c.match(absolute(COMPLETE)))return unavailable();
 return await c.match(absolute(p))||unavailable();
}
self.addEventListener('fetch',e=>{
 const req=e.request;
 if(req.method!=='GET'||new URL(req.url).origin!==self.location.origin)return;
 e.respondWith(releaseFetch(req,RELEASE_MANIFEST));
});
