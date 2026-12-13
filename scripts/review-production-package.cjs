'use strict';
// Candidate commercial package REVIEW only. No deployment or network request.
// Production public configuration is read from the pinned main source, never
// from QA or a service-role key. Output is temporary and deleted after review.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),tmp=fs.mkdtempSync(path.join(os.tmpdir(),'alnoor-commercial-review-'));
const baseline='274fb8f1a8fe62e1f83f06a2afab15c17ce22018';
const origin='https://alnoor-accounting.com',api='https://celjgwkqdyohlgndzwlz.supabase.co',worker='alnoor-accounting';
const qaOrigin='https://alnoor-qa-uyyrbeyq.jahooahmad5.workers.dev',qaApi='https://uyyrbeyqbasxtctedgvd.supabase.co',qaWorker='alnoor-qa-uyyrbeyq';
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const sri=b=>'sha256-'+crypto.createHash('sha256').update(b).digest('base64');
const write=(p,c)=>{const target=path.join(tmp,p);fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,c);};
try{
 const original=fs.readFileSync(path.join(root,'scripts/build-qa.cjs'),'utf8');
 const list=original.match(/const files = \[([\s\S]*?)\];/);
 assert.ok(list);
 const names=[...list[1].matchAll(/'([^']+)'/g)].map(m=>m[1]);
 assert.equal(new Set(names).size,names.length);
 for(const p of names)write(p,fs.readFileSync(path.join(root,p)));
 const cfg=JSON.parse(fs.readFileSync(path.join(root,'wrangler.jsonc'),'utf8'));
 assert.match(cfg.build.command,/deployment is forbidden/);
 // Keep the repository's deployment guard; only the private temporary
 // builder configuration names the production target.
 const pinned=execFileSync('git',['show',baseline+':config.js'],{cwd:root,encoding:'utf8'});
 const context={window:{}};
 vm.runInNewContext(pinned,context,{timeout:1000});
 const conf=context.window.DAFTAR_CLOUD;
 assert.equal(conf?.url,api);
 assert.ok(/^sb_publishable_[A-Za-z0-9_-]+$/.test(conf.key),'Expected public publishable key only');
 const transform=s=>s.replaceAll(qaOrigin,origin).replaceAll(qaApi,api).replaceAll(qaWorker,worker).replaceAll('qaURL','productionURL').replaceAll('qaOrigin','allowedOrigin');
 write('config.js','window.DAFTAR_CLOUD = Object.freeze('+JSON.stringify({url:api,key:conf.key,allowedOrigin:origin})+');\n');
 write('cloud.js',transform(fs.readFileSync(path.join(root,'cloud.js'),'utf8')));
 let builder=transform(original)
   .replaceAll("includes('celjgwkqdyohlgndzwlz')","includes('uyyrbeyqbasxtctedgvd')")
   .replaceAll('dist-qa','dist-commercial')
   .replaceAll('quickprint-v-qa-aln022-r8','quickprint-v-commercial-r863')
   .replaceAll('qa-build.json','commercial-build.json')
   .replaceAll("purpose:'synthetic data only; no production'","purpose:'commercial candidate; not authorized for deployment'")
   .replaceAll('qa_origin','production_origin').replaceAll('qa_api','production_api')
   .replaceAll('Unsafe QA API configuration','Unsafe commercial API configuration')
   .replaceAll('Production API reference: ','QA API reference: ')
   .replaceAll('نسخة اختبار: تم إيقاف التشغيل بسبب عنوان غير معتمد','تم إيقاف التشغيل بسبب عنوان غير معتمد');
 // Remove only the test banners, not the origin/connection guards.
 const before=builder.split('\n');
 const after=before.filter(l=>!l.includes('نسخة اختبار R8.6.3 فقط — بيانات وهمية')&&!l.includes('نسخة طباعة تجريبية — بيانات وهمية فقط'));
 assert.equal(before.length-after.length,2,'Unexpected QA banner transform');
 builder=after.join('\n');
 write('scripts/build-qa.cjs',builder);
 write('wrangler.jsonc',JSON.stringify({...cfg,name:worker,workers_dev:false,preview_urls:false,assets:{...cfg.assets,directory:'./dist-commercial'}}));
 execFileSync(process.execPath,['scripts/build-qa.cjs'],{cwd:tmp,stdio:'inherit'});
 const out=path.join(tmp,'dist-commercial'),read=p=>fs.readFileSync(path.join(out,p));
 const html=read('index.html').toString(),sw=read('sw.js').toString();
 const m=JSON.parse(sw.match(/const RELEASE_MANIFEST = (.*);/)[1]);
 const prefix='release-assets/'+m.id+'/';
 assert.match(m.id,/^[a-f0-9]{64}$/);
 for(const [p,h] of Object.entries(m.assets)){
   const f=p==='/'?'index.html':p==='/print/'?'print/index.html':p.slice(1);
   assert.equal(sha(read(f)),h,'manifest mismatch '+p);
 }
 for(const hit of html.matchAll(/(?:src|href)="(\/release-assets\/[^"]+)" integrity="([^"]+)"/g))assert.equal(sri(read(hit[1].slice(1))),hit[2]);
 const boot=html.match(/Store\.start\((\[[^\]]+\]), function \(\) \{/);
 assert.ok(boot);const scripts=JSON.parse(boot[1]);assert.equal(scripts.length,21);
 for(const item of scripts)assert.equal(sri(read(item.src.slice(1))),item.integrity);
 assert.ok(html.includes('location.origin!=='+JSON.stringify(origin)));
 assert.ok(html.includes("connect-src 'self' "+api));
 assert.ok(!html.includes('نسخة اختبار'));
 const cloud=read(prefix+'cloud.js').toString();
 const start=cloud.indexOf('  const cfg = () => {'),end=cloud.indexOf('  const configured =',start);
 assert.ok(start>=0&&end>start);
 const gate=new Function('window','location','st',cloud.slice(start,end)+'return cfg();');
 const actual={window:{}};vm.runInNewContext(read(prefix+'config.js').toString(),actual,{timeout:1000});
 assert.deepEqual(gate(actual.window,{origin},{}),{url:api,key:conf.key});
 assert.deepEqual(gate(actual.window,{origin},{url:api}),{url:api,key:conf.key});
 for(const wrong of [qaOrigin,'https://other.invalid'])assert.equal(gate(actual.window,{origin:wrong},{}).url,'');
 assert.equal(gate(actual.window,{origin},{url:qaApi}).url,'');
 assert.equal(gate({DAFTAR_CLOUD:{...actual.window.DAFTAR_CLOUD,url:qaApi}},{origin},{}).url,'');
 assert.equal(gate({DAFTAR_CLOUD:{...actual.window.DAFTAR_CLOUD,key:'sb_secret_not_allowed'}},{origin},{}).url,'');
 const allowed=new Set(['index.html','sw.js','print/index.html','_headers','commercial-build.json',...Object.keys(m.assets).filter(p=>!['/','/print/'].includes(p)).map(p=>p.slice(1))]);
 function walk(dir){for(const e of fs.readdirSync(dir,{withFileTypes:true})){
   const p=path.join(dir,e.name);if(e.isDirectory()){walk(p);continue;}
   const rel=path.relative(out,p).split(path.sep).join('/');
   assert.ok(allowed.has(rel),'Unexpected published path '+rel);
   if(/\.(js|html|json|css)$/.test(p)||e.name==='_headers'){
     const s=fs.readFileSync(p,'utf8');
     for(const bad of [qaOrigin,qaApi,qaWorker,'uyyrbeyqbasxtctedgvd','نسخة اختبار R8.6.3'])assert.ok(!s.includes(bad),'QA reference in '+rel);
     if(rel.endsWith('/config.js'))assert.ok(!/sb_secret_|service_role/.test(s));
   }
 }}
 walk(out);
 for(const f of ['app.js','cloud.js','store.js','config.js','supabase.sql','wrangler.jsonc'])assert.ok(!fs.existsSync(path.join(out,f)),'unexpected root asset '+f);
 console.log('PASS production-target package review: '+Object.keys(m.assets).length+' manifest paths, '+scripts.length+' scripts, origin/API guards, no QA endpoints, no SQL or credentials beyond pinned public key. Output deleted; deployment remains disabled.');
 console.log('Release ID: '+m.id);
 if(process.env.ALNOOR_RETAIN_REVIEW==='1'){
   const dest=path.join(root,'commercial-reviewed-assets');
   assert.ok(!fs.existsSync(dest),'Review destination must not exist');
   fs.cpSync(out,dest,{recursive:true,errorOnExist:true,force:false});
   // Record provenance separately from the static asset directory. No Wrangler config,
   // database SQL, private key or deploy command is included.
   fs.writeFileSync(path.join(root,'commercial-review-evidence.json'),JSON.stringify({
     commit:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),
     releaseId:m.id,origin,api,worker,manifestPaths:Object.keys(m.assets).length,
     bootstrapScripts:scripts.length,authorization:'REVIEW ONLY; DO NOT DEPLOY'
   },null,2));
   console.log('Retained reviewed static assets for controlled review only.');
 }
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
