// Release-isolated offline worker. QA build injects a verified manifest.
const RELEASE_MANIFEST = null;
const PREFIX='alnoor-release-', COMPLETE='/__alnoor_complete__', MANIFEST='/__alnoor_manifest__';
const cacheName=id=>PREFIX+id;
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
const absolute=p=>new URL(p,self.location.origin).href;
const sha=async r=>hex(await crypto.subtle.digest('SHA-256',await r.clone().arrayBuffer()));
const manifestText=m=>JSON.stringify({id:m.id,assets:m.assets});
async function sealRelease(c,m){
 const raw=manifestText(m),meta=new Response(raw);
 const seal=m.id+':'+await sha(meta);
 await c.put(absolute(MANIFEST),meta);
 await c.put(absolute(COMPLETE),new Response(seal));
}
async function historicalManifest(c,id){
 try{
   const marker=await c.match(absolute(COMPLETE)),meta=await c.match(absolute(MANIFEST));
   if(!marker||!meta||!marker.ok||!meta.ok||marker.redirected||meta.redirected)return null;
   if(await marker.text()!==id+':'+await sha(meta))return null;
   const m=JSON.parse(await meta.text());
   if(m?.id!==id||!m.assets||typeof m.assets!=='object'||Array.isArray(m.assets)||
      !Object.prototype.hasOwnProperty.call(m.assets,'/'))return null;
   return m;
 }catch(e){return null;}
}
async function hasCurrentSeal(c,m){
 const cached=await historicalManifest(c,m.id);
 return !!cached&&manifestText(cached)===manifestText(m);
}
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
     await sealRelease(c,m);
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
       const sealed=await hasCurrentSeal(c,m);
       const r=await c.match(absolute(p));
       if(sealed&&await matches(r,expected))return r;
     }
     // Missing file, corrupt file, missing marker or evicted cache:
     // revalidate the entire release, fetching only the defective entries.
     await ensureRelease(m);
     const c=await caches.open(name),r=await c.match(absolute(p));
     if(await hasCurrentSeal(c,m)&&await matches(r,expected))return r;
   }catch(e){/* Offline, incorrect server bytes or storage failure. Fail closed. */}
   return unavailable();
 }
 // Historical files must match the sealed manifest saved during their
 // verified installation. Legacy caches without it fail closed.
 // Never use a newer release's manifest, or repair via a mutable network URL.
 try{
   if(!(await caches.keys()).includes(name))return unavailable();
   const c=await caches.open(name),id=name.slice(PREFIX.length);
   const historical=await historicalManifest(c,id);
   if(!historical||!Object.prototype.hasOwnProperty.call(historical.assets,p))return unavailable();
   const expected=historical.assets[p];
   if(typeof expected!=='string'||!/^[a-f0-9]{64}$/.test(expected))return unavailable();
   const r=await c.match(absolute(p));
   return await matches(r,expected)?r:unavailable();
 }catch(e){return unavailable();}
}
self.addEventListener('fetch',e=>{
 const req=e.request;
 if(req.method!=='GET'||new URL(req.url).origin!==self.location.origin)return;
 e.respondWith(releaseFetch(req,RELEASE_MANIFEST));
});
