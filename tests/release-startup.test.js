'use strict';
const assert=require('node:assert/strict');
const {page,OWNER}=require('./helpers');
module.exports=[
 {name:'Built release: intentional worker-blocked context boots with fake API',fn:async base=>{
   const p=await page(base,{cloud:OWNER,device:{serviceWorkers:'block'}});
   try{
     assert.equal(await p.evaluate(()=>!!navigator.serviceWorker.controller),false);
     assert.equal(await p.evaluate(()=>Store.info().idb),true);
     assert.equal(await p.evaluate(()=>typeof route==='function'&&!!window.Cloud),true);
     assert.deepEqual(p.errors,[]);
   }finally{await p.context().close();}
 }},
 {name:'Built release: normal context has verified controller and reloads real app offline',fn:async base=>{
   const p=await page(base,{cloud:OWNER});
   try{
     await p.waitForFunction(()=>booted&&!Cloud.info().busy);
     assert.equal(await p.evaluate(()=>!!navigator.serviceWorker.controller),true);
     assert.ok((await p.evaluate(()=>caches.keys())).some(n=>n.startsWith('alnoor-release-')));
     await p.context().setOffline(true);
     await p.reload({timeout:15000});
     await p.waitForFunction(()=>window.Cloud&&booted,null,{timeout:15000});
     assert.equal(await p.evaluate(()=>Store.info().idb),true);
     assert.deepEqual(p.errors,[]);
   }finally{await p.context().close();}
 }}
];
