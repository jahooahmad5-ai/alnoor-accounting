'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
const store=read('store.js'),settings=read('app/settings.js');
const checkpoint=vm.runInNewContext('('+store.slice(store.indexOf('async function checkpointBeforeUpdate('),store.indexOf('  async function init(release)')).trim()+')');
const gate=vm.runInNewContext('('+settings.slice(settings.indexOf('function safeUpdateReload('),settings.indexOf("if ('serviceWorker' in navigator")).trim()+')');
const raw=JSON.stringify({version:1,accounts:[{id:'cash',balance:42}],items:[{id:'item',qty:7}],invoices:[{id:'sale',lines:[{qty:2,price:8}]}],vouchers:[{id:'receipt',amount:16}],entries:[],transfers:[],seq:{sale:1},settings:{company:'Synthetic QA'}});
const state=JSON.stringify({company:'qa-company',session:{uid:'qa-user',access_token:'DO-NOT-COPY',refresh_token:'DO-NOT-COPY'},dirty:{'invoices/sale':42},gen:1,docVersions:{'invoices/sale':'v1'}});
function storage(opts={}){
 const m=new Map();let n=0;
 const io={version:()=>opts.from===undefined?'7.65':opts.from,cloud:()=>state,unique:()=>String(++n),now:()=>123,
 put:async(k,v)=>{if(opts.fail)throw Error('quota');m.set(k,v);},get:async k=>opts.corrupt?'corrupt':m.get(k)};
 return {m,io};
}
module.exports=[
{name:'Update: exact ledger preserved, no session credentials copied',fn:async()=>{const {m,io}=storage();const k=await checkpoint(raw,'7.68',io);const s=JSON.parse(m.get(k));assert.equal(JSON.stringify(s.db),raw);assert.equal(s.company,'qa-company');assert.equal(s.userId,'qa-user');assert.equal(s.fromVersion,'7.65');assert.equal(s.toVersion,'7.68');assert.equal(m.get(k).includes('DO-NOT-COPY'),false);}},
{name:'Update: same version and empty first boot create no backup',fn:async()=>{const {m,io}=storage({from:'7.68'});assert.equal(await checkpoint(raw,'7.68',io),null);assert.equal(await checkpoint(null,'7.69',io),null);assert.equal(m.size,0);}},
{name:'Update: unknown previous version with data protected',fn:async()=>{const {m,io}=storage({from:null});const k=await checkpoint(raw,'7.68',io);assert.equal(JSON.parse(m.get(k)).fromVersion,'unknown');}},
{name:'Update: version reversal checkpoints current ledger, not old snapshot',fn:async()=>{const {m,io}=storage({from:'7.68'});const newer=JSON.stringify({...JSON.parse(raw),invoices:[...JSON.parse(raw).invoices,{id:'after-upgrade'}]});const k=await checkpoint(newer,'7.65',io);assert.equal(JSON.stringify(JSON.parse(m.get(k)).db),newer);}},
{name:'Update: quota or readback failure refuses checkpoint',fn:async()=>{await assert.rejects(checkpoint(raw,'7.68',storage({fail:true}).io));await assert.rejects(checkpoint(raw,'7.68',storage({corrupt:true}).io));}},
{name:'Update: prior checkpoint not overwritten',fn:async()=>{const {m,io}=storage();const k1=await checkpoint(raw,'7.68',io),k2=await checkpoint(raw,'7.68',io);assert.notEqual(k1,k2);assert.equal(m.size,2);}},
{name:'Update: pending or busy condition prevents reload',fn:async()=>{let calls=0;const a=gate({blocked:()=>true,flush:async()=>true,reload:()=>calls++});assert.equal(await a(),false);assert.equal(calls,0);}},
{name:'Update: failed local flush prevents reload',fn:async()=>{let calls=0;const a=gate({blocked:()=>false,flush:async()=>false,reload:()=>calls++});assert.equal(await a(),false);assert.equal(calls,0);}},
{name:'Update: new busy condition during flush prevents reload',fn:async()=>{let busy=false,calls=0;const a=gate({blocked:()=>busy,flush:async()=>{busy=true;return true;},reload:()=>calls++});assert.equal(await a(),false);assert.equal(calls,0);}},
{name:'Update: safe idle reload executes only once',fn:async()=>{let calls=0;const a=gate({blocked:()=>false,flush:async()=>true,reload:()=>calls++});assert.equal(await a(),true);assert.equal(await a(),false);assert.equal(calls,1);}},
{name:'Update: double click during flush cannot reload twice',fn:async()=>{let calls=0,resolve;const a=gate({blocked:()=>false,flush:()=>new Promise(r=>resolve=r),reload:()=>calls++});const first=a();assert.equal(await a(),false);resolve(true);assert.equal(await first,true);assert.equal(calls,1);}},
];
