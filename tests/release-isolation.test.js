'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'..','sw.js'),'utf8');
const A='a'.repeat(64),B='b'.repeat(64),origin='https://qa.invalid';
const pathA='/release-assets/'+A+'/app.js',pathB='/release-assets/'+B+'/app.js';
const manifest=(id,p,hash)=>({id,assets:{'/':'01'.repeat(32),[p]:hash.repeat(32)}});
function setup(){
 const handlers={},all=new Map(),network=new Map(),calls={skip:0,claim:0,fetch:0};
 function response(body,init=200){const status=typeof init==='number'?init:init.status||200;return {body,status,ok:status<400,type:'basic',redirected:false,clone:()=>response(body,status),text:async()=>String(body),arrayBuffer:async()=>/^\d{1,3}$/.test(String(body))?Uint8Array.of(Number(body)).buffer:Uint8Array.from(String(body),c=>c.charCodeAt(0)).buffer};}
 const caches={keys:async()=>[...all.keys()],delete:async k=>all.delete(k),open:async k=>{
  if(!all.has(k))all.set(k,new Map());
  const m=all.get(k);return {match:async u=>m.get(u)?.clone(),put:async(u,r)=>m.set(u,r.clone())};
 }};
 const self={location:{origin},addEventListener:(k,fn)=>handlers[k]=fn,skipWaiting:async()=>{calls.skip++},clients:{claim:async()=>{calls.claim++}}};
 const URL=class{constructor(url,base){const s=url.startsWith('/')?(base||origin)+url:url;this.href=s;this.origin=s.match(/^https?:\/\/[^/]+/)[0];const [p,q]=s.slice(this.origin.length).split('?');this.pathname=p||'/';this.search=q===undefined?'':'?'+q;}};
 const get=vm.runInNewContext(source+'\n;({installRelease,releaseFetch})',{self,caches,URL,Uint8Array,Response:response,
  crypto:{subtle:{digest:async(_,x)=>{
   const bytes=new Uint8Array(x);
   if(bytes.length===1)return new Uint8Array(32).fill(bytes[0]).buffer;
   // Deterministic test double, not a cryptographic implementation.
   let h=2166136261;for(const b of bytes)h=Math.imul(h^b,16777619)>>>0;
   return Uint8Array.from({length:32},(_,i)=>(h>>>(8*(i%4)))&255).buffer;
  }}},fetch:async u=>{calls.fetch++;const key=typeof u==='string'?u:u.url;if(!network.has(key))throw Error('offline');return response(network.get(key));}});
 const mA=manifest(A,pathA,'02'),mB=manifest(B,pathB,'03');
 const prepare=(m,p,n)=>{network.set(origin+'/','1');network.set(origin+p,String(n));return get.installRelease(m)};
 const read=(p,m=mA,mode='same-origin')=>get.releaseFetch({url:origin+p,method:'GET',mode},m);
 return {all,network,calls,prepare,read,get,mA,mB,response};
}
module.exports=[
{name:'Release: install validates all assets and offline open uses pinned cache',fn:async()=>{const x=setup();await x.prepare(x.mA,pathA,2);x.network.clear();assert.equal((await x.read('/',x.mA,'navigate')).body,'1');assert.equal((await x.read(pathA)).body,'2');}},
{name:'Release: wrong bytes reject install and remove partial cache',fn:async()=>{const x=setup();await assert.rejects(x.prepare(x.mA,pathA,3));assert.equal(x.all.size,0);}},
{name:'Release: missing file rejects install and preserves previous complete release',fn:async()=>{const x=setup();await x.prepare(x.mA,pathA,2);await assert.rejects(x.get.installRelease(x.mB));assert.equal((await x.read(pathA)).body,'2');assert.equal(x.all.has('alnoor-release-'+B),false);}},
{name:'Release: old page receives its own version while newer worker active',fn:async()=>{const x=setup();await x.prepare(x.mA,pathA,2);await x.prepare(x.mB,pathB,3);assert.equal((await x.read(pathA,x.mB)).body,'2');assert.equal((await x.read(pathB,x.mB)).body,'3');}},
{name:'Release: unknown offline or online version fails closed without network fallback',fn:async()=>{const x=setup();await x.prepare(x.mA,pathA,2);x.network.set(origin+pathB,'3');const n=x.calls.fetch;assert.equal((await x.read(pathB)).status,503);assert.equal(x.calls.fetch,n);}},
{name:'Release: stale query and unversioned executable cannot substitute bytes',fn:async()=>{const x=setup();await x.prepare(x.mA,pathA,2);assert.equal((await x.read(pathA+'?v=old')).status,503);assert.equal((await x.read('/app.js?v=7.68')).status,503);}},
{name:'Release: rollback reuses complete verified old cache without touching data',fn:async()=>{const x=setup();await x.prepare(x.mA,pathA,2);await x.prepare(x.mB,pathB,3);x.network.clear();await x.get.installRelease(x.mA);assert.equal((await x.read(pathA,x.mA)).body,'2');assert.equal((await x.read(pathB,x.mA)).body,'3');}},
{name:'Release repair: missing marker is restored only after validating all cached files',fn:async()=>{const x=setup();await x.prepare(x.mA,pathA,2);x.all.get('alnoor-release-'+A).delete(origin+'/__alnoor_complete__');x.network.clear();assert.equal((await x.read(pathA)).body,'2');assert.equal(x.all.get('alnoor-release-'+A).has(origin+'/__alnoor_complete__'),true);}},
{name:'Release repair: missing current asset is downloaded and verified, then works offline',fn:async()=>{const x=setup();await x.prepare(x.mA,pathA,2);x.all.get('alnoor-release-'+A).delete(origin+pathA);const n=x.calls.fetch;assert.equal((await x.read(pathA)).body,'2');assert.equal(x.calls.fetch-n,1);x.network.clear();assert.equal((await x.read(pathA)).body,'2');}},
{name:'Release repair: corrupt cached asset replaced only by expected bytes',fn:async()=>{const x=setup();await x.prepare(x.mA,pathA,2);await x.prepare(x.mB,pathB,3);x.all.get('alnoor-release-'+A).set(origin+pathA,x.all.get('alnoor-release-'+B).get(origin+pathB));assert.equal((await x.read(pathA)).body,'2');}},
{name:'Release repair: wrong network bytes blocked; retry after correction works',fn:async()=>{const x=setup();await x.prepare(x.mA,pathA,2);x.all.get('alnoor-release-'+A).delete(origin+pathA);x.network.set(origin+pathA,'3');assert.equal((await x.read(pathA)).status,503);assert.equal(x.all.get('alnoor-release-'+A).has(origin+pathA),false);x.network.set(origin+pathA,'2');assert.equal((await x.read(pathA)).body,'2');}},
{name:'Release repair: offline missing asset fails closed but preserves other usable files',fn:async()=>{const x=setup();await x.prepare(x.mA,pathA,2);x.all.get('alnoor-release-'+A).delete(origin+pathA);x.network.clear();assert.equal((await x.read(pathA)).status,503);assert.equal((await x.read('/',x.mA,'navigate')).body,'1');x.network.set(origin+pathA,'2');assert.equal((await x.read(pathA)).body,'2');}},
{name:'Release repair: complete cache eviction recovers current release online',fn:async()=>{const x=setup();await x.prepare(x.mA,pathA,2);x.all.delete('alnoor-release-'+A);assert.equal((await x.read(pathA)).body,'2');x.network.clear();assert.equal((await x.read('/',x.mA,'navigate')).body,'1');}},
{name:'Release repair: missing asset in old release never falls back to newer release',fn:async()=>{const x=setup();await x.prepare(x.mA,pathA,2);await x.prepare(x.mB,pathB,3);x.all.get('alnoor-release-'+A).delete(origin+pathA);const n=x.calls.fetch;assert.equal((await x.read(pathA,x.mB)).status,503);assert.equal(x.calls.fetch,n);assert.equal((await x.read(pathB,x.mB)).body,'3');}},
{name:'Release repair: unknown path within current release does not access network',fn:async()=>{const x=setup();await x.prepare(x.mA,pathA,2);const n=x.calls.fetch;assert.equal((await x.read('/release-assets/'+A+'/unknown.js')).status,503);assert.equal(x.calls.fetch,n);}},
{name:'Release repair: concurrent requests share repair and download once',fn:async()=>{const x=setup();await x.prepare(x.mA,pathA,2);x.all.get('alnoor-release-'+A).delete(origin+pathA);const n=x.calls.fetch;const rs=await Promise.all([x.read(pathA),x.read(pathA),x.read(pathA)]);assert.equal(rs.every(r=>r.body==='2'),true);assert.equal(x.calls.fetch-n,1);}},
{name:'Release repair: reinstall with a missing file recovers without deleting good assets',fn:async()=>{const x=setup();await x.prepare(x.mA,pathA,2);x.all.get('alnoor-release-'+A).delete(origin+pathA);await x.get.installRelease(x.mA);assert.equal((await x.read(pathA)).body,'2');}},

{name:'Historical release: reject corrupted cached bytes while new worker is active',fn:async()=>{const x=setup();await x.prepare(x.mA,pathA,2);await x.prepare(x.mB,pathB,3);x.all.get('alnoor-release-'+A).set(origin+pathA,x.response('3'));const n=x.calls.fetch;assert.equal((await x.read(pathA,x.mB)).status,503);assert.equal(x.calls.fetch,n);assert.equal((await x.read(pathB,x.mB)).body,'3');}},
{name:'Historical release: valid bytes serve offline with own sealed manifest',fn:async()=>{const x=setup();await x.prepare(x.mA,pathA,2);await x.prepare(x.mB,pathB,3);x.network.clear();assert.equal((await x.read(pathA,x.mB)).body,'2');}},
{name:'Historical release: altered manifest fails checksum even if wrong bytes match its hash',fn:async()=>{const x=setup();await x.prepare(x.mA,pathA,2);await x.prepare(x.mB,pathB,3);const c=x.all.get('alnoor-release-'+A);c.set(origin+'/__alnoor_manifest__',x.response(JSON.stringify({id:A,assets:{'/':'01'.repeat(32),[pathA]:'03'.repeat(32)}})));c.set(origin+pathA,x.response('3'));assert.equal((await x.read(pathA,x.mB)).status,503);}},
{name:'Historical release: missing metadata refuses even otherwise valid cached file',fn:async()=>{const x=setup();await x.prepare(x.mA,pathA,2);await x.prepare(x.mB,pathB,3);x.all.get('alnoor-release-'+A).delete(origin+'/__alnoor_manifest__');assert.equal((await x.read(pathA,x.mB)).status,503);}},
{name:'Historical release: legacy bare completion marker is not a trusted seal',fn:async()=>{const x=setup();await x.prepare(x.mA,pathA,2);await x.prepare(x.mB,pathB,3);x.all.get('alnoor-release-'+A).set(origin+'/__alnoor_complete__',x.response(A));assert.equal((await x.read(pathA,x.mB)).status,503);}},
{name:'Historical release: metadata copied from another release cannot authorize files',fn:async()=>{const x=setup();await x.prepare(x.mA,pathA,2);await x.prepare(x.mB,pathB,3);const a=x.all.get('alnoor-release-'+A),b=x.all.get('alnoor-release-'+B);for(const p of ['/__alnoor_manifest__','/__alnoor_complete__'])a.set(origin+p,b.get(origin+p));assert.equal((await x.read(pathA,x.mB)).status,503);}},
{name:'Historical release: unlisted cached file rejected even with valid seal',fn:async()=>{const x=setup();await x.prepare(x.mA,pathA,2);await x.prepare(x.mB,pathB,3);const p='/release-assets/'+A+'/unknown.js';x.all.get('alnoor-release-'+A).set(origin+p,x.response('2'));assert.equal((await x.read(p,x.mB)).status,503);}},
{name:'Current release: damaged metadata regenerated from embedded trusted manifest offline',fn:async()=>{const x=setup();await x.prepare(x.mA,pathA,2);x.all.get('alnoor-release-'+A).delete(origin+'/__alnoor_manifest__');x.network.clear();assert.equal((await x.read(pathA)).body,'2');assert.equal(x.all.get('alnoor-release-'+A).has(origin+'/__alnoor_manifest__'),true);}},

];
