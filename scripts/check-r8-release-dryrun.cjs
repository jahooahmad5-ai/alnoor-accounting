'use strict';
// Run AFTER node scripts/build-qa.cjs in a clean checkout. No network, no database.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const out=path.join(__dirname,'..','dist-r8-release-dryrun');
const manifest=JSON.parse(fs.readFileSync(path.join(out,'release-build.json'),'utf8'));
assert.equal(manifest.revision,'R8.4-REHEARSAL');
assert.equal(manifest.deployable,false);
assert.equal(manifest.origin,'https://r8-release.invalid');
assert.equal(manifest.api,'https://celjgwkqdyohlgndzwlz.supabase.co');
assert.ok(!fs.existsSync(path.join(out,'tests')));
assert.ok(!fs.readdirSync(out).some(f=>f.endsWith('.sql')));
const html=fs.readFileSync(path.join(out,'index.html'),'utf8');
assert.match(html,/r8-release-dryrun-r84/);
assert.match(html,/حزمة تحضير R8/);
assert.match(html,/Content-Security-Policy/);
const sw=fs.readFileSync(path.join(out,'sw.js'),'utf8');
const printSw=fs.readFileSync(path.join(out,'print/sw.js'),'utf8');
const origin=manifest.origin;
async function testWorker(source, scope, expected, old, routes, required) {
  const handlers={}, buckets=new Map();
  const resolve=x=>new URL(typeof x==='string'?x:x.url,origin+scope).href;
  const normalized=(x,ignore)=>{const u=new URL(resolve(x));if(ignore)u.search='';return u.href;};
  class Req {constructor(url,opt={}){this.url=resolve(url);this.method=opt.method||'GET';this.mode=opt.mode||'navigate';}}
  const response=url=>({url,ok:true,type:'basic',redirected:false,clone(){return response(url);}});
  const caches={
    async open(name) { if(!buckets.has(name))buckets.set(name,new Map());const data=buckets.get(name);
      return {async addAll(rs){for(const r of rs){assert.ok(!new URL(r.url).pathname.endsWith('/index.html'),'redirect must not be precached');data.set(r.url,response(r.url));}},
        async match(r,opt={}){const key=normalized(r,opt.ignoreSearch);for(const [k,v] of data)if(normalized(k,opt.ignoreSearch)===key)return v;},
        async put(r,v){data.set(resolve(r),v);}};
    },async keys(){return [...buckets.keys()];},async delete(k){return buckets.delete(k);}
  };
  await caches.open(old);await caches.open('quickprint-share');
  const self={location:{origin},navigator:{onLine:false},addEventListener:(k,fn)=>handlers[k]=fn,skipWaiting(){},clients:{claim(){}}};
  vm.runInNewContext(source,{self,caches,Request:Req,URL,Date,fetch:()=>Promise.reject(Error('offline')),setTimeout,clearTimeout});
  for(const name of ['install','activate']){const work=[];handlers[name]({waitUntil:p=>work.push(p)});await Promise.all(work);}
  assert.ok(buckets.has(expected));assert.ok(!buckets.has(old));assert.ok(buckets.has('quickprint-share'));
  for(const f of required)assert.ok(buckets.get(expected).has(resolve(f)),'missing precache '+f);
  for(const [route,wanted] of routes){
    let result;const work=[];handlers.fetch({request:new Req(route),waitUntil:p=>work.push(p),respondWith:p=>result=p});
    if(wanted===null) await assert.rejects(result,/offline/);
    else {const r=await result;assert.equal(r.url,resolve(wanted));assert.equal(r.redirected,false);}
    await Promise.all(work);
  }
}
async function run(){
 await testWorker(sw,'/','daftar-r8-release-dryrun-r84','daftar-v208',
 [['/','/'],['/index.html','/'],['/index.html?x=1','/'],['/print/','/print/'],['/print/index.html','/print/'],['/print/?x=1','/print/'],['/unknown',null]],
 ['print/','print/sw.js','print/manifest.json','print/icon.svg','print/icon-192.png','print/icon-512.png']);
 await testWorker(printSw,'/print/','quickprint-v-r8-release-dryrun','quickprint-v4',
 [['/print/','/print/'],['/print/index.html','/print/'],['/print/index.html?x=1','/print/'],['/unknown',null]],['./','manifest.json','icon.svg','icon-192.png','icon-512.png']);
 console.log('PASS: R8 rehearsal simulated offline and cache upgrade checks');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
