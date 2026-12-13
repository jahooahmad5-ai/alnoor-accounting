'use strict';
// Exact old application + new verified bundle, same isolated loopback origin.
// No customer data, real cloud, or external deployment.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http'),{execFileSync}=require('node:child_process');
const {chromium}=require('playwright');
const {makeFixture,serveFixture}=require('./release-fixture');
const root=path.join(__dirname,'..'),legacy='274fb8f1a8fe62e1f83f06a2afab15c17ce22018';
const git=p=>execFileSync('git',['show',legacy+':'+p],{cwd:root,maxBuffer:16*1024*1024});
const list=fs.readFileSync(path.join(root,'scripts/build-qa.cjs'),'utf8').match(/const files = \[([\s\S]*?)\];/);
assert.ok(list);
const old=new Map([...list[1].matchAll(/'([^']+)'/g)].map(m=>['/'+m[1],git(m[1])]));
// Disable cloud in old app; retain its actual accounting and storage code.
old.set('/config.js',Buffer.from('window.DAFTAR_CLOUD={url:"",key:""};'));
const current=makeFixture();
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.ico':'image/x-icon'};
const badPath='/release-assets/'+current.manifest.id+'/app.js';
let phase='legacy',brokenRequests=0;
const server=http.createServer((q,r)=>{
 const p=new URL(q.url,'http://127.0.0.1').pathname;
 if(phase==='broken'&&p===badPath){brokenRequests++;r.writeHead(503,{'Cache-Control':'no-store'});return r.end('synthetic interrupted download');}
 if(phase!=='legacy')return serveFixture(q,r);
 const file=p.endsWith('/')?p+'index.html':p,body=old.get(file);
 if(!body){r.writeHead(404);return r.end();}
 r.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream','Cache-Control':'no-store'});r.end(body);
});
const waitBoot=async(p,v)=>p.waitForFunction(v=>typeof APP_VERSION!=='undefined'&&APP_VERSION===v&&typeof booted!=='undefined'&&booted&&window.Store&&Store.info().idb&&window.Cloud&&window.Calc&&document.readyState==='complete',v,{timeout:20000});
const metrics=()=>({ids:db.invoices.map(x=>x.id).sort(),receipts:db.vouchers.map(x=>x.id).sort(),qty:engine().stock['upgrade-item'].qty,roll:rollAll(),totals:sums()});
const stored=async p=>p.evaluate(async()=>JSON.parse(await Store.get('daftar-db-v1')));
(async()=>{
 let browser,ctx;
 try{
  await new Promise((ok,no)=>{server.once('error',no);server.listen(0,'127.0.0.1',ok)});
  const origin='http://127.0.0.1:'+server.address().port;
  browser=await chromium.launch({args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
  ctx=await browser.newContext();
  // The browser resolver blocks all non-loopback hosts; route external
  // requests only. Do not intercept offline same-origin navigations.
  await ctx.route(u=>u.origin!==origin,r=>r.abort('blockedbyclient'));
  await ctx.addInitScript(()=>{if(!sessionStorage.getItem('commercial-init')){sessionStorage.setItem('commercial-init','1');if(!localStorage.getItem('daftar-cloud-v1'))localStorage.setItem('daftar-cloud-v1',JSON.stringify({url:'https://local-only.invalid',dirty:{}}));}});
  let p=await ctx.newPage();
  const errors=[],trace=[],pending=new Map();
  function observe(page){
    page.on('pageerror',e=>errors.push(e.message));
    page.on('request',r=>pending.set(r,r.method()+' '+r.url()));
    page.on('requestfinished',r=>pending.delete(r));
    page.on('requestfailed',r=>{pending.delete(r);trace.push('failed '+r.url()+' '+r.failure()?.errorText);});
    page.on('response',r=>{if(r.status()>=400)trace.push(r.status()+' '+r.url());});
  }
  observe(p);
  async function offlineReopen(label){
    const previous=await p.evaluate(()=>performance.timeOrigin);
    try{
      // The load event also waits for non-accounting resources. Require an
      // actual new committed navigation, then full dynamic application boot.
      await p.reload({waitUntil:'domcontentloaded',timeout:20000});
      await waitBoot(p,'7.71');
      await p.waitForFunction(t=>performance.timeOrigin!==t,previous);
      assert.equal(await p.evaluate(()=>!!navigator.serviceWorker.controller),true);
      assert.equal(await p.evaluate(()=>navigator.onLine),false);
      console.log('Offline navigation '+label+': app booted under worker');
    }catch(e){
      console.error('Offline navigation failed '+label,JSON.stringify({pending:[...pending.values()],trace:trace.slice(-40),errors}));
      throw e;
    }
  }
  await p.goto(origin+'/#/');
  await waitBoot(p,'7.62');
  await p.waitForFunction(()=>!!navigator.serviceWorker.controller,null,{timeout:20000});
  await p.evaluate(async()=>{
    const d=seed();d.settings.company='Commercial synthetic upgrade';d.settings.startDate='2026-01-01';
    d.accounts.push({id:'upgrade-customer',code:'112999',name:'Synthetic customer',type:'asset',parent:'customers',group:false});
    d.items.push({id:'upgrade-item',name:'Synthetic item',openQty:10,openCost:10,buyPrice:10,sellPrice:30});
    d.invoices.push({id:'upgrade-sale',type:'sale',no:1,date:'2026-02-01',created:1,pay:'credit',party:'upgrade-customer',cashAcc:'cash',cur:'base',discount:0,addition:0,lines:[{item:'upgrade-item',qty:2,price:30}]});
    d.vouchers.push({id:'upgrade-receipt',type:'receipt',no:1,date:'2026-02-02',created:2,acc:'upgrade-customer',cashAcc:'cash',amount:10,cur:'base'});
    d.seq.sale=1;db=d;save();await Store.flush();
  });
  const before=await stored(p),beforeMetrics=await p.evaluate(metrics);
  assert.equal(beforeMetrics.qty,8);
  await ctx.setOffline(true);await p.reload();await waitBoot(p,'7.62');
  assert.deepEqual(await stored(p),before);assert.deepEqual(await p.evaluate(metrics),beforeMetrics);
  console.log('PASS 1: actual 7.62 ledger survives offline reload');
  await ctx.setOffline(false);
  phase='broken';
  const failure=await p.evaluate(async()=>{
    const reg=await navigator.serviceWorker.getRegistration();
    const wait=new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('interrupted install not observed')),20000);
      reg.addEventListener('updatefound',()=>{
        const w=reg.installing;
        if(!w)return;
        const inspect=()=>{if(w.state==='redundant'||w.state==='activated'){clearTimeout(timer);resolve(w.state);}};
        w.addEventListener('statechange',inspect);inspect();
      },{once:true});
    });
    await reg.update();return wait;
  });
  assert.equal(failure,'redundant');assert.ok(brokenRequests>0);
  assert.equal(await p.evaluate(()=>APP_VERSION),'7.62');
  assert.deepEqual(await stored(p),before);assert.deepEqual(await p.evaluate(metrics),beforeMetrics);
  console.log('PASS 2: failed verified worker install leaves legacy app and ledger intact');
  phase='current';
  // A new document load may be caused by the legacy controllerchange handler.
  // Wait for that real navigation, not a synthetic change of version metadata.
  await p.evaluate(async()=>{const reg=await navigator.serviceWorker.getRegistration();await reg.update();}).catch(e=>{if(!/Execution context was destroyed|navigation/i.test(e.message))throw e;});
  await p.waitForFunction(async id=>(await caches.keys()).includes('alnoor-release-'+id)&&!!(await (await caches.open('alnoor-release-'+id)).match(location.origin+'/__alnoor_complete__')),current.manifest.id,{timeout:30000});
  // Close the old tab after writes are flushed; keep the exact same profile.
  await p.close();pending.clear();p=await ctx.newPage();observe(p);
  await p.goto(origin+'/#/');await waitBoot(p,'7.71');
  await p.waitForFunction(()=>!!navigator.serviceWorker.controller,null,{timeout:20000});
  assert.deepEqual(await p.evaluate(metrics),beforeMetrics);
  const rescue=await p.evaluate(async()=>{const ks=await Store.keys('bak:update-');return Promise.all(ks.map(async k=>JSON.parse(await Store.get(k))));});
  assert.ok(rescue.some(x=>x.toVersion==='7.71'&&JSON.stringify(x.db)===JSON.stringify(before)),'exact pre-upgrade rescue missing');
  const after=await stored(p);
  for(const key of ['accounts','items','invoices','vouchers'])assert.deepEqual(after[key],before[key],key+' changed during upgrade');
  console.log('PASS 3: actual 7.62 to 7.71, ledger metrics and durable rescue preserved');
  await ctx.setOffline(true);await offlineReopen('before new invoice');
  assert.deepEqual(await p.evaluate(metrics),beforeMetrics);
  await p.evaluate(async()=>{
    db.invoices.push({...db.invoices.find(x=>x.id==='upgrade-sale'),id:'after-upgrade-sale',no:2,created:3,lines:[{item:'upgrade-item',qty:1,price:30}]});
    db.seq.sale=2;
    if(!(await save())||!(await Store.flush()))throw Error('post-upgrade save failed');
  });
  await offlineReopen('after new invoice');
  const post=await p.evaluate(metrics);
  assert.equal(post.qty,7);assert.deepEqual(post.ids,['after-upgrade-sale','upgrade-sale']);
  assert.equal((await stored(p)).invoices.length,2);
  assert.deepEqual(errors,[]);
  // Also exercise a truly closed tab and a fresh tab in the same profile.
  await p.close();pending.clear();p=await ctx.newPage();observe(p);
  await p.goto(origin+'/#/',{waitUntil:'domcontentloaded',timeout:20000});
  await waitBoot(p,'7.71');
  assert.equal(await p.evaluate(()=>!!navigator.serviceWorker.controller),true);
  assert.deepEqual(await p.evaluate(metrics),post);
  assert.equal((await stored(p)).invoices.length,2);
  assert.deepEqual(errors,[]);
  console.log('PASS 4: new offline sale survives real 7.71 reload; previous sale retained');
  console.log('PASS local commercial browser rehearsal; cloud migration and safe rollback remain separate gates.');
 }finally{if(ctx)await ctx.close();if(browser)await browser.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});
