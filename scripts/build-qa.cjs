'use strict';
// This build deliberately publishes only the browser assets, not repository source,
// database SQL, tests or Git metadata. Never use it for production.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const out = path.join(root, 'dist-qa');
const origin = 'https://alnoor-qa-uyyrbeyq.jahooahmad5.workers.dev';
const api = 'https://uyyrbeyqbasxtctedgvd.supabase.co';
const worker = 'alnoor-qa-uyyrbeyq';
const files = [
 'app/backup.js','app/car.js','app/home.js','app/hubs.js','app/invoices.js','app/items.js','app/parties.js','app/pos.js','app/reports.js','app/settings.js','app/ui.js','app/vouchers.js','app/whatsapp.js',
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
html = html.replace('<body>','<body>\n<div role="status" style="position:fixed;top:0;left:0;right:0;z-index:9999;background:#facc15;color:#111;text-align:center;font-size:12px;pointer-events:none">نسخة اختبار ALN-005 فقط — بيانات وهمية</div>');
html = html.replace(boot,'<script>if(location.origin!=='+JSON.stringify(origin)+'||window.DAFTAR_CLOUD?.url!=='+JSON.stringify(api)+'){document.body.textContent="نسخة اختبار: تم إيقاف التشغيل بسبب عنوان غير معتمد";}else Store.start(');
html=html.replaceAll('?v=7.62','?v=7.62-qa-r3');
let sw=read('sw.js');
if(sw.split("const CACHE = 'daftar-v208';").length!==2) throw new Error('Unexpected service worker version');
sw=sw.replace("const CACHE = 'daftar-v208';","const CACHE = 'daftar-qa-aln005-r3';");
fs.mkdirSync(out,{recursive:true});
if(fs.readdirSync(out).length) throw new Error('QA output directory must be empty; use a clean checkout');
for (const f of files) {
 const dest=path.join(out,f); fs.mkdirSync(path.dirname(dest),{recursive:true});
 fs.copyFileSync(path.join(root,f),dest);
}
fs.writeFileSync(path.join(out,'index.html'),html);
fs.writeFileSync(path.join(out,'sw.js'),sw);
fs.writeFileSync(path.join(out,'_headers'),"/*\n  Content-Security-Policy: "+policy+"\n  X-Robots-Tag: noindex, nofollow\n");
fs.writeFileSync(path.join(out,'qa-build.json'),JSON.stringify({revision:'ALN005-R3',worker,qa_origin:origin,qa_api:api,purpose:'synthetic data only; no production'},null,2));
console.log('QA static build ready: '+(files.length+2)+' files, target '+worker);
