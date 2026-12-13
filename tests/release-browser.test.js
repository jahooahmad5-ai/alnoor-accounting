'use strict';
// Actual Chromium Service Worker, CacheStorage and SHA-256; synthetic assets only.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const http=require('node:http'),crypto=require('node:crypto'),{execFileSync}=require('node:child_process');
const {chromium}=require('playwright');
const root=path.join(__dirname,'..');
const sha=x=>crypto.createHash('sha256').update(x).digest('hex');
const sw=fs.readFileSync(path.join(root,'sw.js'),'utf8');
const A='a'.repeat(64),B='b'.repeat(64);
const url=(id)=>'/release-assets/'+id+'/app.js';
const bundles=[A,B].map((id,i)=>{
 const html='<html><title>Synthetic '+i+'</title><body>QA only</body></html>',js='window.syntheticRelease='+i+';';
 return {id,html,js,manifest:{id,assets:{'/':sha(html),[url(id)]:sha(js)}}};
});
async function withBrowser(fn){
 let active=0,broken=false;
 const server=http.createServer((req,res)=>{
  const p=new URL(req.url,'http://localhost').pathname,b=bundles[active];
  res.setHeader('Cache-Control','no-store');
  if(p==='/sw.js'){
   res.setHeader('Content-Type','text/javascript');
   return res.end(sw.replace('const RELEASE_MANIFEST = null;','const RELEASE_MANIFEST = '+JSON.stringify(b.manifest)+';'));
  }
  if(p==='/'){res.setHeader('Content-Type','text/html');return res.end(b.html);}
  const chosen=bundles.find(x=>url(x.id)===p);
  if(chosen){res.setHeader('Content-Type','text/javascript');return res.end(broken?'wrong bytes':chosen.js);}
  res.statusCode=404;res.end('not found');
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
 const origin='http://127.0.0.1:'+server.address().port;
 let browser,ctx;
 try{
  browser=await chromium.launch({args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
  ctx=await browser.newContext();
  const p=await ctx.newPage();
  await p.goto(origin);
  await p.evaluate(async()=>{
    await navigator.serviceWorker.register('/sw.js',{updateViaCache:'none'});
    await navigator.serviceWorker.ready;
    if(!navigator.serviceWorker.controller)await new Promise(r=>navigator.serviceWorker.addEventListener('controllerchange',r,{once:true}));
  });
  const read=path=>p.evaluate(async path=>{const r=await fetch(path);return {status:r.status,body:await r.text()}},path);
  const remove=(id,pth)=>p.evaluate(async([id,pth])=>(await caches.open('alnoor-release-'+id)).delete(location.origin+pth),[id,pth]);
  const corrupt=(id,pth)=>p.evaluate(async([id,pth])=>(await caches.open('alnoor-release-'+id)).put(location.origin+pth,new Response('damaged')),[id,pth]);
  const upgrade=async(i)=>{
    active=i;
    await p.evaluate(async()=>{
      const reg=await navigator.serviceWorker.getRegistration();
      await new Promise((resolve,reject)=>{
        const timeout=setTimeout(()=>reject(Error('controllerchange timeout')),20000);
        navigator.serviceWorker.addEventListener('controllerchange',()=>{clearTimeout(timeout);resolve()},{once:true});
        reg.update().catch(reject);
      });
    });
  };
  await fn({p,ctx,read,remove,corrupt,upgrade,setBroken:v=>{broken=v}});
 }finally{
  if(ctx)await ctx.close();
  if(browser)await browser.close();
  await new Promise(r=>server.close(r));
 }
}
module.exports=[
{name:'Release package: actual QA build and all manifest SHA-256/SRI references',fn:async()=>{
 const out=path.join(root,'dist-qa');
 if(fs.existsSync(out))throw Error('dist-qa already exists; use clean checkout');
 try{
  execFileSync(process.execPath,['scripts/build-qa.cjs'],{cwd:root,stdio:'pipe'});
  const generated=fs.readFileSync(path.join(out,'sw.js'),'utf8');
  const m=JSON.parse(generated.match(/const RELEASE_MANIFEST = (.*);/)[1]);
  for(const [p,h] of Object.entries(m.assets)){
   const f=p==='/'?'index.html':p==='/print/'?'print/index.html':p.slice(1);
   assert.equal(sha(fs.readFileSync(path.join(out,f))),h,p);
  }
  const html=fs.readFileSync(path.join(out,'index.html'),'utf8');
  const list=JSON.parse(html.match(/Store\.start\((\[[^\]]+\]), function/)[1]);
  assert(list.length>10);
  for(const a of list){
   assert(a.src.startsWith('/release-assets/'+m.id+'/'));
   assert.equal(a.integrity,'sha256-'+crypto.createHash('sha256').update(fs.readFileSync(path.join(out,a.src.slice(1)))).digest('base64'));
  }
  assert(!fs.existsSync(path.join(out,'app.js')));
  assert(!fs.existsSync(path.join(out,'cloud.js')));
  assert(!fs.existsSync(path.join(out,'store.js')));
 }finally{if(fs.existsSync(out))fs.rmSync(out,{recursive:true,force:true});}
}},
{name:'Real Chromium: verified current repair, offline cache, new worker, corrupted historical asset and rollback',fn:()=>withBrowser(async x=>{
 assert.equal((await x.read(url(A))).body,bundles[0].js);
 await x.remove(A,url(A));x.setBroken(true);
 assert.equal((await x.read(url(A))).status,503);
 x.setBroken(false);
 assert.equal((await x.read(url(A))).body,bundles[0].js);
 await x.ctx.setOffline(true);
 assert.equal((await x.read(url(A))).body,bundles[0].js);
 await x.ctx.setOffline(false);
 await x.upgrade(1);
 assert.equal((await x.read(url(B))).body,bundles[1].js);
 assert.equal((await x.read(url(A))).body,bundles[0].js);
 await x.corrupt(A,url(A));
 assert.equal((await x.read(url(A))).status,503);
 assert.equal((await x.read(url(B))).body,bundles[1].js);
 await x.upgrade(0);
 assert.equal((await x.read(url(A))).body,bundles[0].js);
 await x.ctx.setOffline(true);
 assert.equal((await x.read(url(A))).body,bundles[0].js);
})}
];
