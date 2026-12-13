'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'..','sw.js'),'utf8');
const A='a'.repeat(64),B='b'.repeat(64),origin='https://qa.invalid';
const pathA='/release-assets/'+A+'/app.js',pathB='/release-assets/'+B+'/app.js';
const manifest=(id,p,hash)=>({id,assets:{'/':'01',[p]:hash}});
function setup(){
 const handlers={},all=new Map(),network=new Map(),calls={skip:0,claim:0,fetch:0};
 function response(body,init=200){const status=typeof init==='number'?init:init.status||200;return {body,status,ok:status<400,type:'basic',redirected:false,clone:()=>response(body,status),arrayBuffer:async()=>Uint8Array.of(Number(body)).buffer};}
 const caches={keys:async()=>[...all.keys()],delete:async k=>all.delete(k),open:async k=>{
  if(!all.has(k))all.set(k,new Map());
  const m=all.get(k);return {match:async u=>m.get(u)?.clone(),put:async(u,r)=>m.set(u,r.clone())};
 }};
 const self={location:{origin},addEventListener:(k,fn)=>handlers[k]=fn,skipWaiting:async()=>{calls.skip++},clients:{claim:async()=>{calls.claim++}}};
 const URL=class{constructor(url,base){const s=url.startsWith('/')?(base||origin)+url:url;this.href=s;this.origin=s.match(/^https?:\/\/[^/]+/)[0];const [p,q]=s.slice(this.origin.length).split('?');this.pathname=p||'/';this.search=q===undefined?'':'?'+q;}};
 const get=vm.runInNewContext(source+'\n;({installRelease,releaseFetch})',{self,caches,URL,Uint8Array,Response:response,
  crypto:{subtle:{digest:async(_,x)=>x}},fetch:async u=>{calls.fetch++;const key=typeof u==='string'?u:u.url;if(!network.has(key))throw Error('offline');return response(network.get(key));}});
 const mA=manifest(A,pathA,'02'),mB=manifest(B,pathB,'03');
 const prepare=(m,p,n)=>{network.set(origin+'/','1');network.set(origin+p,String(n));return get.installRelease(m)};
 const read=(p,m=mA,mode='same-origin')=>get.releaseFetch({url:origin+p,method:'GET',mode},m);
 return {all,network,calls,prepare,read,get,mA,mB};
}
module.exports=[
{name:'Release: install validates all assets and offline open uses pinned cache',fn:async()=>{const x=setup();await x.prepare(x.mA,pathA,2);x.network.clear();assert.equal((await x.read('/',x.mA,'navigate')).body,'1');assert.equal((await x.read(pathA)).body,'2');}},
{name:'Release: wrong bytes reject install and remove partial cache',fn:async()=>{const x=setup();await assert.rejects(x.prepare(x.mA,pathA,3));assert.equal(x.all.size,0);}},
{name:'Release: missing file rejects install and preserves previous complete release',fn:async()=>{const x=setup();await x.prepare(x.mA,pathA,2);await assert.rejects(x.get.installRelease(x.mB));assert.equal((await x.read(pathA)).body,'2');assert.equal(x.all.has('alnoor-release-'+B),false);}},
{name:'Release: old page receives its own version while newer worker active',fn:async()=>{const x=setup();await x.prepare(x.mA,pathA,2);await x.prepare(x.mB,pathB,3);assert.equal((await x.read(pathA,x.mB)).body,'2');assert.equal((await x.read(pathB,x.mB)).body,'3');}},
{name:'Release: unknown offline or online version fails closed without network fallback',fn:async()=>{const x=setup();await x.prepare(x.mA,pathA,2);x.network.set(origin+pathB,'3');const n=x.calls.fetch;assert.equal((await x.read(pathB)).status,503);assert.equal(x.calls.fetch,n);}},
{name:'Release: stale query and unversioned executable cannot substitute bytes',fn:async()=>{const x=setup();await x.prepare(x.mA,pathA,2);assert.equal((await x.read(pathA+'?v=old')).status,503);assert.equal((await x.read('/app.js?v=7.68')).status,503);}},
{name:'Release: rollback reuses complete verified old cache without touching data',fn:async()=>{const x=setup();await x.prepare(x.mA,pathA,2);await x.prepare(x.mB,pathB,3);x.network.clear();await x.get.installRelease(x.mA);assert.equal((await x.read(pathA,x.mA)).body,'2');assert.equal((await x.read(pathB,x.mA)).body,'3');}},
{name:'Release: incomplete cache is never served',fn:async()=>{const x=setup();await x.prepare(x.mA,pathA,2);x.all.get('alnoor-release-'+A).delete(origin+'/__alnoor_complete__');assert.equal((await x.read(pathA)).status,503);}},
];
