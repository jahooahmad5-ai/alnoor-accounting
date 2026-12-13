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
// Repair only files whose expected hashes are known from this worker's
// embedded manifest. A newer release cannot guess hashes for an older one.
const repairs=new Map();
async function matches(r,expected){
 if(!r||!r.ok||r.redirected)return false;
 try{return hex(await crypto.subtle.digest('SHA-256',await r.clone().arrayBuffer()))===expected;}
 catch(e){return false;}
}
function ensureRelease(m){
 if(!m||!/^[a-f0-9]{64}$/.test(m.id)||!m.assets['/'])return Promise.reject(Error('Missing release manifest'));
 const name=cacheName(m.id);
 if(repairs.has(name))return repairs.get(name);
 const task=(async()=>{
   const existed=(await caches.keys()).includes(name);
   const c=await caches.open(name);
   try{
     for(const [p,h] of Object.entries(m.assets)){
       if(await matches(await c.match(absolute(p)),h))continue;
       await c.put(absolute(p),await verifiedResponse(p,h));
     }
     await c.put(absolute(COMPLETE),new Response(m.id));
   }catch(e){
     // A failed fresh install must not leave a partial release. During a
     // repair, preserve all previously cached usable files and never delete
     // the last available release or any accounting data.
     if(!existed)await caches.delete(name);
     throw e;
   }
 })();
 repairs.set(name,task);
 return task.finally(()=>{if(repairs.get(name)===task)repairs.delete(name);});
}
async function installRelease(m){return ensureRelease(m);}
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
 const current=m&&name===cacheName(m.id);
 if(current){
   // Do not fetch arbitrary paths, even if they look versioned.
   if(!Object.prototype.hasOwnProperty.call(m.assets,p))return unavailable();
   const expected=m.assets[p];
   try{
     if((await caches.keys()).includes(name)){
       const c=await caches.open(name);
       const marker=await c.match(absolute(COMPLETE));
       const r=await c.match(absolute(p));
       if(marker&&await matches(r,expected))return r;
     }
     // Missing file, corrupt file, missing marker or evicted cache:
     // revalidate the entire release, fetching only the defective entries.
     await ensureRelease(m);
     const c=await caches.open(name),r=await c.match(absolute(p));
     if(await c.match(absolute(COMPLETE))&&await matches(r,expected))return r;
   }catch(e){/* Offline, incorrect server bytes or storage failure. Fail closed. */}
   return unavailable();
 }
 // Old releases may use their previously completed exact cache only.
 // Never attempt repair with the current release's manifest or URLs.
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
