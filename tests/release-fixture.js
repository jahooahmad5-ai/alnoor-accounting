'use strict';
// Exercise the REAL QA packager and worker with loopback-only fake cloud bytes.
// Never copied to dist-qa or deployed. No test flag in the production builder.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),{execFileSync}=require('node:child_process');
const {MOCK_ORIGINS,testCloudSource,testConfigSource}=require('./qa-mock');
const ROOT=path.join(__dirname,'..');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const sri=b=>'sha256-'+crypto.createHash('sha256').update(b).digest('base64');
const TYPES={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.ico':'image/x-icon'};
let fixture;
function makeFixture(){
 if(fixture)return fixture;
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'alnoor-ci-'));
 try{
   const script=fs.readFileSync(path.join(ROOT,'scripts/build-qa.cjs'),'utf8');
   const listed=script.match(/const files = \[([\s\S]*?)\];/);
   if(!listed)throw Error('Missing build allowlist');
   const names=[...listed[1].matchAll(/'([^']+)'/g)].map(m=>m[1]);
   for(const p of [...names,'scripts/build-qa.cjs','wrangler.jsonc']){
     const dest=path.join(tmp,p);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.copyFileSync(path.join(ROOT,p),dest);
   }
   execFileSync(process.execPath,['scripts/build-qa.cjs'],{cwd:tmp,stdio:'pipe'});
   const out=path.join(tmp,'dist-qa'),assets=new Map();
   function walk(dir,prefix=''){
     for(const e of fs.readdirSync(dir,{withFileTypes:true})){
       const rel=prefix+'/'+e.name,p=path.join(dir,e.name);
       if(e.isDirectory())walk(p,rel);else assets.set(rel,fs.readFileSync(p));
     }
   }
   walk(out);
   const worker=assets.get('/sw.js').toString('utf8');
   const match=worker.match(/const RELEASE_MANIFEST = (.*);/);
   if(!match)throw Error('Missing built manifest');
   const manifest=JSON.parse(match[1]);
   const releaseBase='/release-assets/'+manifest.id+'/';
   let html=assets.get('/index.html').toString('utf8');
   // The production origin gate is replaced only in the isolated fixture.
   // Preserve the actual bootstrap and integrity checking.
   const gate='if(location.origin!=="https://alnoor-qa-uyyrbeyq.jahooahmad5.workers.dev"||window.DAFTAR_CLOUD?.url!=="https://uyyrbeyqbasxtctedgvd.supabase.co")';
   if(html.split(gate).length!==2)throw Error('Unexpected QA gate');
   html=html.replace(gate,'if(location.hostname!=="127.0.0.1"||location.protocol!=="http:"||!'+JSON.stringify(MOCK_ORIGINS)+'.includes(window.DAFTAR_CLOUD?.url))');
   const qaApi='https://uyyrbeyqbasxtctedgvd.supabase.co';
   html=html.replaceAll(qaApi,MOCK_ORIGINS.join(' '));
   let print=assets.get('/print/index.html').toString('utf8').replaceAll(qaApi,MOCK_ORIGINS.join(' '));
   for(const [name,transform] of [['config.js',()=>testConfigSource()],['cloud.js',testCloudSource]]){
     const key=releaseBase+name,before=assets.get(key);
     if(!before)throw Error('Missing built '+name);
     const after=Buffer.from(transform(before.toString('utf8')));
     const old=sri(before),next=sri(after);
     if(!html.includes(old))throw Error('Missing integrity for '+name);
     html=html.replaceAll(old,next);
     assets.set(key,after);manifest.assets[key]=sha(after);
   }
   assets.set('/index.html',Buffer.from(html));assets.set('/print/index.html',Buffer.from(print));
   manifest.assets['/']=sha(assets.get('/index.html'));
   manifest.assets['/print/']=sha(assets.get('/print/index.html'));
   assets.set('/sw.js',Buffer.from(worker.replace(match[0],'const RELEASE_MANIFEST = '+JSON.stringify(manifest)+';')));
   for(const [p,h] of Object.entries(manifest.assets)){
     const key=p==='/'?'/index.html':p==='/print/'?'/print/index.html':p;
     if(!assets.has(key)||sha(assets.get(key))!==h)throw Error('Fixture integrity mismatch: '+p);
   }
   fixture={assets,manifest};return fixture;
 }finally{fs.rmSync(tmp,{recursive:true,force:true});}
}
function serveFixture(q,r){
 const u=new URL(q.url,'http://127.0.0.1'),pathname=u.pathname;
 const p=pathname.endsWith('/')?pathname+'index.html':pathname;
 const data=makeFixture().assets.get(p);
 if(!data){r.writeHead(404);return r.end();}
 r.writeHead(200,{'Content-Type':TYPES[path.extname(p)]||'application/octet-stream','Cache-Control':'no-store'});
 r.end(data);
}
module.exports={makeFixture,serveFixture};
