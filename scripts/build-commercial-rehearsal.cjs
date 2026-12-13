'use strict';
// Commercial packaging rehearsal: isolated temporary build, no real credentials,
// no valid deployment origin, and no deployment command. Never publish output.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),vm=require('node:vm'),assert=require('node:assert/strict'),{execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'alnoor-commercial-rehearsal-'));
const origin='https://alnoor-commercial.invalid',api='https://alnoor-api.invalid',worker='alnoor-rehearsal-disabled';
const qaOrigin='https://alnoor-qa-uyyrbeyq.jahooahmad5.workers.dev',qaApi='https://uyyrbeyqbasxtctedgvd.supabase.co',qaWorker='alnoor-qa-uyyrbeyq';
const forbidden=[qaOrigin,qaApi,'celjgwkqdyohlgndzwlz'];
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const sri=b=>'sha256-'+crypto.createHash('sha256').update(b).digest('base64');
const write=(p,c)=>{const target=path.join(tmp,p);fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,c);};
try{
 const original=fs.readFileSync(path.join(root,'scripts/build-qa.cjs'),'utf8');
 const list=original.match(/const files = \[([\s\S]*?)\];/);
 assert.ok(list,'builder allowlist');
 const names=[...list[1].matchAll(/'([^']+)'/g)].map(m=>m[1]);
 assert.equal(new Set(names).size,names.length);
 for(const p of names)write(p,fs.readFileSync(path.join(root,p)));
 const transform=s=>s.replaceAll(qaOrigin,origin).replaceAll(qaApi,api).replaceAll(qaWorker,worker);
 // Do not load or copy any real publishable key into the rehearsal output.
 write('config.js','window.DAFTAR_CLOUD = Object.freeze('+JSON.stringify({url:api,key:'sb_publishable_synthetic_rehearsal_only',qaOrigin:origin})+');\n');
 write('cloud.js',transform(fs.readFileSync(path.join(root,'cloud.js'),'utf8')));
 const builder=transform(original).replaceAll('نسخة اختبار R8.6.3 فقط — بيانات وهمية','حزمة تحضير تجاري — ممنوع النشر').replaceAll('نسخة طباعة تجريبية — بيانات وهمية فقط','طباعة تحضيرية — ممنوع النشر');
 write('scripts/build-qa.cjs',builder);
 const cfg=JSON.parse(fs.readFileSync(path.join(root,'wrangler.jsonc'),'utf8'));
 assert.match(cfg.build.command,/deployment is forbidden/);
 write('wrangler.jsonc',JSON.stringify({...cfg,name:worker}));
 execFileSync(process.execPath,['scripts/build-qa.cjs'],{cwd:tmp,stdio:'inherit'});
 const out=path.join(tmp,'dist-qa');
 const read=p=>fs.readFileSync(path.join(out,p));
 const html=read('index.html').toString(),sw=read('sw.js').toString();
 const m=JSON.parse(sw.match(/const RELEASE_MANIFEST = (.*);/)[1]);
 assert.match(m.id,/^[a-f0-9]{64}$/);
 const prefix='release-assets/'+m.id+'/';
 for(const [p,h] of Object.entries(m.assets)){
   const file=p==='/'?'index.html':p==='/print/'?'print/index.html':p.slice(1);
   assert.equal(sha(read(file)),h,'manifest mismatch '+p);
 }
 for(const match of html.matchAll(/(?:src|href)="(\/release-assets\/[^"]+)" integrity="([^"]+)"/g))assert.equal(sri(read(match[1].slice(1))),match[2]);
 const boot=html.match(/Store\.start\((\[[^\]]+\]), function \(\) \{/);
 assert.ok(boot);const scripts=JSON.parse(boot[1]);assert.ok(scripts.length>15);
 for(const item of scripts)assert.equal(sri(read(item.src.slice(1))),item.integrity);
 assert.ok(html.includes('location.origin!=='+JSON.stringify(origin)));
 assert.ok(html.includes("connect-src 'self' "+api));
 assert.ok(html.includes('ممنوع النشر'));
 const cloud=read(prefix+'cloud.js').toString();
 const start=cloud.indexOf('  const cfg = () => {'),end=cloud.indexOf('  const configured =',start);
 assert.ok(start>=0&&end>start);
 const gate=new Function('window','location','st',cloud.slice(start,end)+'return cfg();');
 const context={window:{}};vm.runInNewContext(read(prefix+'config.js').toString(),context);
 const conf=context.window.DAFTAR_CLOUD;
 assert.equal(conf.key,'sb_publishable_synthetic_rehearsal_only');
 assert.equal(gate(context.window,{origin},{}).url,api);
 for(const wrong of [qaOrigin,'https://other.invalid'])assert.equal(gate(context.window,{origin:wrong},{}).url,'');
 assert.equal(gate(context.window,{origin},{url:qaApi}).url,'');
 assert.equal(gate({DAFTAR_CLOUD:{...conf,url:qaApi}},{origin},{}).url,'');
 function walk(dir){for(const e of fs.readdirSync(dir,{withFileTypes:true})){const p=path.join(dir,e.name);if(e.isDirectory())walk(p);else if(/\.(js|html|json|css)$/.test(p)||e.name==='_headers'){const s=fs.readFileSync(p,'utf8');for(const bad of forbidden)assert.ok(!s.includes(bad),'real endpoint in '+e.name);assert.ok(!/sb_secret_|service_role/.test(s)||!p.endsWith('/config.js'));}}}
 walk(out);
 for(const f of ['app.js','cloud.js','store.js','config.js','supabase.sql','wrangler.jsonc'])assert.ok(!fs.existsSync(path.join(out,f)),'unexpected root asset '+f);
 console.log('PASS commercial rehearsal: '+Object.keys(m.assets).length+' manifest entries, '+scripts.length+' bootstrap scripts, origin guards, no live API or root executable. Temporary package deleted.');
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
