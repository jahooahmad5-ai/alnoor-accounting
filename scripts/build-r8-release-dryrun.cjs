'use strict';
// Non-deployable production rehearsal: placeholder .invalid origin, no network.
// Output must never be published. Final origin and deployment require separate approval.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {execFileSync}=require('node:child_process');
const assert=require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const out = path.join(root, 'dist-r8-release-dryrun');
const origin = 'https://r8-release.invalid';
const api = 'https://celjgwkqdyohlgndzwlz.supabase.co';
const baseline = '274fb8f1a8fe62e1f83f06a2afab15c17ce22018';
const tested = '86fbbb6a0b71e64be6c049f2130fe0e418a936da';
const files = [
 'app/backup.js','app/car.js','app/home.js','app/hubs.js','app/invoices.js','app/items.js','app/parties.js','app/pos.js','app/reports.js','app/settings.js','app/ui.js','app/vouchers.js','app/whatsapp.js',
 'print/index.html','print/sw.js','print/manifest.json','print/icon.svg','print/icon-192.png','print/icon-512.png',
 'app.js','apple-touch-icon.png','calc.js','cloud.js','config.js','favicon.ico','favicon.png',
 'fonts/plex-ar-400.woff2','fonts/plex-ar-500.woff2','fonts/plex-ar-600.woff2','fonts/plex-ar-700.woff2','fonts/plex-la-400.woff2','fonts/plex-la-500.woff2','fonts/plex-la-600.woff2','fonts/plex-la-700.woff2',
 'icon-192.png','icon-512.png','icon-maskable-512.png','import.js','index.html','lib/qrcode.js','lib/xlsx.full.min.js','manifest.json','order.js','printer.js','store.js','styles.css','sw.js','voice.js'
];
const read = f => fs.readFileSync(path.join(root,f),'utf8');
const gitFile=(ref,p)=>execFileSync('git',['show',ref+':'+p],{cwd:root,encoding:'utf8'});
const context={window:{}};
vm.runInNewContext(gitFile(baseline,'config.js'),context,{timeout:1000});
const c=context.window.DAFTAR_CLOUD;
if(c?.url!==api || c.qaOrigin || !/^sb_publishable_/.test(c.key||'')) throw Error('Unexpected baseline public configuration');
const releaseConfig='window.DAFTAR_CLOUD = Object.freeze('+JSON.stringify({url:api,key:c.key,releaseOrigin:origin})+');\n';
const qaCloud=read('cloud.js');
const start=qaCloud.indexOf('  const cfg = () => {');
const end=qaCloud.indexOf('  const configured =',start);
if(start<0||end<0||!qaCloud.slice(start,end).includes("const qaURL = 'https://uyyrbeyqbasxtctedgvd.supabase.co'"))throw Error('QA guard anchor changed');
const releaseGuard=`  const cfg = () => {
    const c=window.DAFTAR_CLOUD||{};
    const expectedURL='https://celjgwkqdyohlgndzwlz.supabase.co';
    const expectedOrigin='https://r8-release.invalid';
    if(location.origin!==expectedOrigin || c.releaseOrigin!==expectedOrigin || c.url!==expectedURL ||
       !/^sb_publishable_/.test(c.key||'') ||
       (st.url && st.url.trim().replace(/\\/+$/,'')!==expectedURL))
      return {url:'',key:''};
    return {url:expectedURL,key:c.key};
  };
`;
const cloud=qaCloud.slice(0,start)+releaseGuard+qaCloud.slice(end);
const cfgTest=new Function('window','location','st',releaseGuard+'return cfg()');
const mockKey='sb_publishable_synthetic_rehearsal';
const conf={url:api,key:mockKey,releaseOrigin:origin};
for(const [site,setting,stored,expected] of [
 [origin,conf,{},api],
 [origin,conf,{url:api+'/',key:'old-key'},api],
 ['https://unapproved.invalid',conf,{},''],
 [origin,{...conf,url:'https://wrong.invalid'}, {},''],
 [origin,conf,{url:'https://wrong.invalid'},''],
 [origin,{...conf,releaseOrigin:''},{},''],
 [origin,{...conf,key:'invalid'},{},'']
]) assert.equal(cfgTest({DAFTAR_CLOUD:setting},{origin:site},stored).url,expected);
new vm.Script(cloud);new vm.Script(releaseConfig);
for (const f of files) {
 if (!fs.statSync(path.join(root,f)).isFile()) throw new Error('Missing asset: '+f);
 if (/\.(js|html|json|css)$/.test(f) && !['config.js','cloud.js'].includes(f) && read(f).includes('uyyrbeyqbasxtctedgvd')) throw new Error('Unexpected QA API reference: '+f);
 if (f.endsWith('.js')) new vm.Script(read(f), {filename:f});
 if (f.endsWith('.json')) JSON.parse(read(f));
}
const policy = "connect-src 'self' "+api+"; object-src 'none'; base-uri 'self'; form-action 'self'";
let html = read('index.html');
const head = '<head>';
const boot = '<script>Store.start(';
if (html.split(head).length !== 2 || html.split(boot).length !== 2) throw new Error('Unexpected HTML bootstrap');
html = html.replace(head,head+'\n<meta http-equiv="Content-Security-Policy" content="'+policy+'">\n<meta name="robots" content="noindex,nofollow">');
html = html.replace('<body>','<body>\n<div role="status" style="position:fixed;top:0;left:0;right:0;z-index:9999;background:#facc15;color:#111;text-align:center;font-size:12px;pointer-events:none">حزمة تحضير R8 — غير صالحة للنشر</div>');
html = html.replace(boot,'<script>if(location.origin!=='+JSON.stringify(origin)+'||window.DAFTAR_CLOUD?.url!=='+JSON.stringify(api)+'){document.body.textContent="حزمة تحضير: التشغيل محظور خارج عنوان الاعتماد";}else Store.start(');
html=html.replaceAll('?v=7.65','?v=7.65-r8-release-dryrun-r84');

 // QA hosting redirects index.html to its canonical directory. Never precache that redirect.
function qaOfflineWorker(source, cacheFrom, cacheTo, paths) {
 const oldFallback = "return caches.match(req, { ignoreSearch: true }).then(r => r || (req.mode === 'navigate' ? caches.match('index.html') : undefined));";
 const oldFiles = "'./', 'index.html',";
 if (source.split(oldFallback).length !== 2 || source.split(oldFiles).length !== 2 || source.split(cacheFrom).length !== 2)
  throw new Error('Unexpected service worker source');
 const fallback = "return caches.open(CACHE).then(async c => { const r = await c.match(req, { ignoreSearch: true }); if (r && !r.redirected) return r; const path = new URL(req.url).pathname; if (req.mode === 'navigate' && "+JSON.stringify(paths)+".includes(path)) { const home = await c.match('./'); if (home && !home.redirected) return home; } });";
 return source.replace(cacheFrom,cacheTo).replace(oldFiles,"'./',").replace(oldFallback,fallback);
}
let sw=qaOfflineWorker(read('sw.js'),"const CACHE = 'daftar-v211';","const CACHE = 'daftar-r8-release-dryrun-r84';",['/','/index.html']);
// Make quick print available from the main worker even before its own worker is installed.
const printPrecache = ['print/','print/sw.js','print/manifest.json','print/icon.svg','print/icon-192.png','print/icon-512.png'];
const mainPrecacheAnchor = "const FILES = ['./',";
const mainFallbackAnchor = "const path = new URL(req.url).pathname;";
if (sw.split(mainPrecacheAnchor).length !== 2 || sw.split(mainFallbackAnchor).length !== 2)
 throw new Error('Unexpected main QA service worker');
sw=sw.replace(mainPrecacheAnchor, mainPrecacheAnchor+printPrecache.map(x=>JSON.stringify(x)).join(',')+',');
sw=sw.replace(mainFallbackAnchor, mainFallbackAnchor+" if (req.mode === 'navigate' && ['/print/','/print/index.html'].includes(path)) { const page = await c.match('print/'); if (page && !page.redirected) return page; }");
let printSw=qaOfflineWorker(read('print/sw.js'),"const CACHE = 'quickprint-v4';","const CACHE = 'quickprint-v-r8-release-dryrun';",['/print/','/print/index.html']);
let printHtml=read('print/index.html');
for (const match of printHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)) new vm.Script(match[1], {filename:'print/index.html'});
printHtml=printHtml.replace('<head>','<head>\n<meta http-equiv="Content-Security-Policy" content="'+policy+'">\n<meta name="robots" content="noindex,nofollow">');
printHtml=printHtml.replace('<body>','<body>\n<div role="status" style="background:#facc15;color:#111;text-align:center;font-size:12px">حزمة طباعة للتحضير — غير صالحة للنشر</div>');
new vm.Script(sw,{filename:'QA sw.js'});
new vm.Script(printSw,{filename:'QA print/sw.js'});
fs.mkdirSync(out,{recursive:true});
if(fs.readdirSync(out).length) throw new Error('Rehearsal output directory must be empty; use a clean checkout');
for (const f of files) {
 const dest=path.join(out,f); fs.mkdirSync(path.dirname(dest),{recursive:true});
 fs.copyFileSync(path.join(root,f),dest);
}
fs.writeFileSync(path.join(out,'config.js'),releaseConfig);
fs.writeFileSync(path.join(out,'cloud.js'),cloud);
fs.writeFileSync(path.join(out,'index.html'),html);
fs.writeFileSync(path.join(out,'sw.js'),sw);
fs.writeFileSync(path.join(out,'print/sw.js'),printSw);
fs.writeFileSync(path.join(out,'print/index.html'),printHtml);
fs.writeFileSync(path.join(out,'_headers'),"/*\n  Content-Security-Policy: "+policy+"\n  X-Robots-Tag: noindex, nofollow\n");
for(const f of files.filter(x=>/\.(js|html|json|css)$/.test(x))){
  const content=fs.readFileSync(path.join(out,f),'utf8');
  assert.ok(!content.includes('uyyrbeyqbasxtctedgvd')&&!content.includes('alnoor-qa-uyyrbeyq'),'QA endpoint in release rehearsal '+f);
}
fs.writeFileSync(path.join(out,'release-build.json'),JSON.stringify({revision:'R8.4-REHEARSAL',source:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),previousTestedR8:tested,baseline,origin,api,deployable:false},null,2));
console.log('PASS: isolated non-deployable R8 release rehearsal, '+files.length+' assets; 7 origin/config guard checks passed');