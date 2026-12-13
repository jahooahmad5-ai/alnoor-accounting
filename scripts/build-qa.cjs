'use strict';
// This build deliberately publishes only the browser assets, not repository source,
// database SQL, tests or Git metadata. Never use it for production.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '..');
const out = path.join(root, 'dist-qa');
const origin = 'https://alnoor-qa-uyyrbeyq.jahooahmad5.workers.dev';
const api = 'https://uyyrbeyqbasxtctedgvd.supabase.co';
const worker = 'alnoor-qa-uyyrbeyq';
const files = [
 'app/backup.js','app/car.js','app/home.js','app/hubs.js','app/invoices.js','app/items.js','app/parties.js','app/pos.js','app/reports.js','app/settings.js','app/ui.js','app/vouchers.js','app/whatsapp.js',
 'print/index.html','print/sw.js','print/manifest.json','print/icon.svg','print/icon-192.png','print/icon-512.png',
 'app.js','apple-touch-icon.png','calc.js','cloud.js','config.js','favicon.ico','favicon.png',
 'fonts/plex-ar-400.woff2','fonts/plex-ar-500.woff2','fonts/plex-ar-600.woff2','fonts/plex-ar-700.woff2','fonts/plex-la-400.woff2','fonts/plex-la-500.woff2','fonts/plex-la-600.woff2','fonts/plex-la-700.woff2',
 'icon-192.png','icon-512.png','icon-maskable-512.png','import.js','index.html','lib/qrcode.js','lib/xlsx.full.min.js','manifest.json','order.js','printer.js','store.js','styles.css','sw.js','voice.js'
];
const read = f => fs.readFileSync(path.join(root,f),'utf8');
const config = JSON.parse(read('wrangler.jsonc'));
if (config.name !== worker || config.assets?.directory !== './dist-qa' || config.routes || config.route || config.main || config.preview_urls !== false)
 throw new Error('Unsafe Wrangler configuration');
const context = {window:{}};
vm.runInNewContext(read('config.js'),context,{timeout:1000});
const c = context.window.DAFTAR_CLOUD;
if (c?.url !== api || c.qaOrigin !== origin || !/^sb_publishable_/.test(c.key || ''))
 throw new Error('Unsafe QA API configuration');
for (const f of files) {
 if (!fs.statSync(path.join(root,f)).isFile()) throw new Error('Missing asset: '+f);
 if (/\.(js|html|json|css)$/.test(f) && read(f).includes('celjgwkqdyohlgndzwlz')) throw new Error('Production API reference: '+f);
 if (f.endsWith('.js')) new vm.Script(read(f), {filename:f});
 if (f.endsWith('.json')) JSON.parse(read(f));
}
const policy = "connect-src 'self' "+api+"; object-src 'none'; base-uri 'self'; form-action 'self'";
let html = read('index.html');
const head = '<head>';
const boot = '<script>Store.start(';
if (html.split(head).length !== 2 || html.split(boot).length !== 2) throw new Error('Unexpected HTML bootstrap');
html = html.replace(head,head+'\n<meta http-equiv="Content-Security-Policy" content="'+policy+'">\n<meta name="robots" content="noindex,nofollow">');
html = html.replace('<body>','<body>\n<div role="status" style="position:fixed;top:0;left:0;right:0;z-index:9999;background:#facc15;color:#111;text-align:center;font-size:12px;pointer-events:none">نسخة اختبار R8.6.1 فقط — بيانات وهمية</div>');
html = html.replace(boot,'<script>if(location.origin!=='+JSON.stringify(origin)+'||window.DAFTAR_CLOUD?.url!=='+JSON.stringify(api)+'){document.body.textContent="نسخة اختبار: تم إيقاف التشغيل بسبب عنوان غير معتمد";}else Store.start(');
// Physical content-addressed paths, not mutable version query parameters.
const digest=data=>crypto.createHash('sha256').update(data).digest('hex');
const sourceHash=crypto.createHash('sha256');
for(const p of [...files,'scripts/build-qa.cjs'].sort())
 sourceHash.update(p+'\0'+digest(fs.readFileSync(path.join(root,p)))+'\n');
const releaseId=sourceHash.digest('hex'),releaseBase='/release-assets/'+releaseId+'/';
const immutable=files.filter(p=>!p.startsWith('print/')&&!['sw.js','index.html','manifest.json'].includes(p));
const sri=p=>'sha256-'+crypto.createHash('sha256').update(fs.readFileSync(path.join(root,p))).digest('base64');
const asset=p=>({src:releaseBase+p,integrity:sri(p)});
html=html.replace(/<script src="(config\.js|store\.js)(?:\?[^"]*)?"><\/script>/g,(_,p)=>
 '<script src="'+releaseBase+p+'" integrity="'+sri(p)+'" crossorigin="anonymous"></script>');
const scriptArray=/Store\.start\((\[[^\]]+\]), function \(\) \{/;
if(!scriptArray.test(html))throw Error('Missing release bootstrap list');
html=html.replace(scriptArray,(_,list)=>{
 const names=[...list.matchAll(/'([^']+)'/g)].map(x=>x[1].split('?')[0]);
 if(!names.length||names.some(p=>!immutable.includes(p)||!p.endsWith('.js')))throw Error('Invalid bootstrap list');
 return 'Store.start('+JSON.stringify(names.map(asset))+', function () {';
});
html=html.replace(/(href|src)="([^"]+)"(?=[^>]*>)/g,(all,attr,url)=>{
 const p=url.split('?')[0];
 if(!immutable.includes(p)||p.endsWith('.js'))return all;
 return attr+'="'+releaseBase+p+'"';
});
const css=releaseBase+'styles.css';
html=html.replace('href="'+css+'"','href="'+css+'" integrity="'+sri('styles.css')+'" crossorigin="anonymous"');
html=html.replace('<script src="'+releaseBase+'config.js"', '<script>window.__alnoorAssets='+JSON.stringify({xlsx:asset('lib/xlsx.full.min.js')})+';</script>\n<script src="'+releaseBase+'config.js"');
if(!html.includes('integrity="'+sri('store.js')+'"')||!html.includes('window.__alnoorAssets='))throw Error('Missing release integrity');
function qaOfflineWorker(source, cacheFrom, cacheTo, paths) {
 const oldFallback = "return caches.match(req, { ignoreSearch: true }).then(r => r || (req.mode === 'navigate' ? caches.match('index.html') : undefined));";
 const oldFiles = "'./', 'index.html',";
 if (source.split(oldFallback).length !== 2 || source.split(oldFiles).length !== 2 || source.split(cacheFrom).length !== 2)
  throw new Error('Unexpected service worker source');
 const fallback = "return caches.open(CACHE).then(async c => { const r = await c.match(req, { ignoreSearch: true }); if (r && !r.redirected) return r; const path = new URL(req.url).pathname; if (req.mode === 'navigate' && "+JSON.stringify(paths)+".includes(path)) { const home = await c.match('./'); if (home && !home.redirected) return home; } });";
 return source.replace(cacheFrom,cacheTo).replace(oldFiles,"'./',").replace(oldFallback,fallback);
}
let printSw=qaOfflineWorker(read('print/sw.js'),"const CACHE = 'quickprint-v4';","const CACHE = 'quickprint-v-qa-aln022-r8';",['/print/','/print/index.html']);
let printHtml=read('print/index.html');
for (const match of printHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)) new vm.Script(match[1], {filename:'print/index.html'});
printHtml=printHtml.replace('<head>','<head>\n<meta http-equiv="Content-Security-Policy" content="'+policy+'">\n<meta name="robots" content="noindex,nofollow">');
printHtml=printHtml.replace('<body>','<body>\n<div role="status" style="background:#facc15;color:#111;text-align:center;font-size:12px">نسخة طباعة تجريبية — بيانات وهمية فقط</div>');
const manifestAssets={ '/':digest(html), '/print/':digest(printHtml), '/print/sw.js':digest(printSw) };
for(const p of immutable)manifestAssets[releaseBase+p]=digest(fs.readFileSync(path.join(root,p)));
for(const p of files.filter(p=>p.startsWith('print/')&&!['print/index.html','print/sw.js'].includes(p)))manifestAssets['/'+p]=digest(fs.readFileSync(path.join(root,p)));
for(const p of ['manifest.json','icon-192.png','icon-512.png','icon-maskable-512.png','favicon.ico','favicon.png','apple-touch-icon.png'])manifestAssets['/'+p]=digest(fs.readFileSync(path.join(root,p)));
const marker='const RELEASE_MANIFEST = null;';
const workerSource=read('sw.js');
if(workerSource.split(marker).length!==2)throw Error('Missing worker manifest placeholder');
const sw=workerSource.replace(marker,'const RELEASE_MANIFEST = '+JSON.stringify({id:releaseId,assets:manifestAssets})+';');
new vm.Script(sw,{filename:'QA sw.js'});
new vm.Script(printSw,{filename:'QA print/sw.js'});
fs.mkdirSync(out,{recursive:true});
if(fs.readdirSync(out).length) throw new Error('QA output directory must be empty; use a clean checkout');
for (const f of files) {
 if(!immutable.includes(f)||/\.(png|ico)$/.test(f)){
  const dest=path.join(out,f);fs.mkdirSync(path.dirname(dest),{recursive:true});
  fs.copyFileSync(path.join(root,f),dest);
 }
 if(immutable.includes(f)){
  const dest=path.join(out,releaseBase.slice(1),f);fs.mkdirSync(path.dirname(dest),{recursive:true});
  fs.copyFileSync(path.join(root,f),dest);
 }
}
fs.writeFileSync(path.join(out,'index.html'),html);
fs.writeFileSync(path.join(out,'sw.js'),sw);
fs.writeFileSync(path.join(out,'print/sw.js'),printSw);
fs.writeFileSync(path.join(out,'print/index.html'),printHtml);
fs.writeFileSync(path.join(out,'_headers'),"/*\n  Content-Security-Policy: "+policy+"\n  X-Robots-Tag: noindex, nofollow\n");
fs.writeFileSync(path.join(out,'qa-build.json'),JSON.stringify({revision:'ALN022-R8.6.1',release_id:releaseId,worker,qa_origin:origin,qa_api:api,purpose:'synthetic data only; no production'},null,2));
console.log('QA static build ready: '+(files.length+2)+' files, target '+worker);
